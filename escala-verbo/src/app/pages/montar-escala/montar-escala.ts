import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import {
  Culto, CultoDepartamento, Departamento, Escala, Funcao, Indisponibilidade,
  Membro, MembroDepartamento, STATUS_NOME, TIPOS,
} from '../../core/models';
import { diaMes, hora, hoje, iniciais, inicioDoDia, isoDia, isoHora, semanaCurta, semanaLonga, somarDias } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

interface Candidato {
  membro: Membro;
  estado: 'livre' | 'conflito' | 'indisponivel' | 'aqui';
  rotulo: string;
}

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-montar-escala',
  imports: [FormsModule, AjudaTela, RouterLink],
  templateUrl: './montar-escala.html',
  styleUrl: './montar-escala.scss',
})
export class MontarEscala implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);
  private router = inject(Router);

  /** ?culto=ID na URL */
  readonly culto = input<string>();

  protected cultos = signal<Culto[]>([]);
  protected cultoId = signal<string>('');
  protected atual = computed(() => this.cultos().find((c) => c.id === this.cultoId()) ?? null);

  protected deps = signal<Departamento[]>([]);
  protected cds = signal<CultoDepartamento[]>([]);
  protected escalas = signal<Escala[]>([]);
  protected sobrepostas = signal<(Escala & { tituloCulto: string })[]>([]);
  protected membros = signal<Membro[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);
  protected funcoes = signal<Funcao[]>([]);
  protected indisponiveis = signal<Indisponibilidade[]>([]);
  /** escalas com pedido de troca aberto */
  protected comTroca = signal<Set<string>>(new Set());

  protected carregando = signal(true);
  protected alerta = signal<{ titulo: string; texto: string } | null>(null);
  protected sucesso = signal('');

  protected depSel = signal<string | null>(null);
  protected funcaoSel = '';
  protected busca = signal('');
  protected todos = signal(false);

  protected STATUS_NOME = STATUS_NOME;
  protected iniciais = iniciais;
  protected hora = hora;
  protected tipoNome = (t: string) => TIPOS.find((x) => x.valor === t)?.nome ?? t;

  protected rotuloCulto = (c: Culto) =>
    `${semanaCurta(c.inicio)}, ${diaMes(c.inicio)} · ${hora(c.inicio)} — ${c.titulo}`;
  protected rotuloLongo = computed(() => {
    const c = this.atual();
    return c ? `${semanaLonga(c.inicio)}, ${diaMes(c.inicio)} · ${hora(c.inicio)}` : '';
  });

  /** Departamentos que servem neste culto (com vagas). */
  protected depsDoCulto = computed(() => {
    const cds = this.cds();
    const lista = cds.length
      ? cds.map((x) => ({ dep: this.deps().find((d) => d.id === x.departamento_id)!, vagas: x.vagas })).filter((x) => x.dep)
      : this.deps().map((d) => ({ dep: d, vagas: d.vagas_padrao }));
    return lista
      .map((x) => ({
        ...x,
        editavel: this.auth.podeEditarEscala(x.dep, this.membros()),
        escalas: this.escalas().filter((e) => e.departamento_id === x.dep.id),
        coordenador: this.nome(x.dep.coordenador_id),
      }))
      .sort((a, b) => Number(b.editavel) - Number(a.editavel) || a.dep.nome.localeCompare(b.dep.nome));
  });

  protected depSelecionado = computed(() => this.deps().find((d) => d.id === this.depSel()) ?? null);
  protected funcoesDoDep = computed(() => this.funcoes().filter((f) => f.departamento_id === this.depSel()));

  protected candidatos = computed<Candidato[]>(() => {
    const dep = this.depSel();
    if (!dep) return [];
    const daEquipe = new Set(this.equipes().filter((e) => e.departamento_id === dep).map((e) => e.membro_id));
    const termo = this.busca().trim().toLowerCase();
    return this.membros()
      .filter((m) => m.ativo && (this.todos() || daEquipe.has(m.id)))
      .filter((m) => !termo || m.nome.toLowerCase().includes(termo))
      .map((m) => this.avaliar(m, dep))
      .sort((a, b) => ordem[a.estado] - ordem[b.estado] || a.membro.nome.localeCompare(b.membro.nome));
  });

  ngOnInit() {
    this.iniciar();
  }

  private async iniciar() {
    try {
      const h = hoje();
      const [cultos, deps, membros, equipes, funcoes] = await Promise.all([
        this.data.cultosEntre(inicioDoDia(somarDias(h, -1)), inicioDoDia(somarDias(h, 90))),
        this.data.departamentos(),
        this.data.membros(),
        this.data.equipes(),
        this.data.funcoes(),
      ]);
      let lista = cultos;
      const pedido = this.culto();
      if (pedido && !lista.some((c) => c.id === pedido)) {
        const c = await this.data.culto(pedido);
        if (c) lista = [c, ...lista];
      }
      this.cultos.set(lista);
      this.deps.set(deps);
      this.membros.set(membros);
      this.equipes.set(equipes);
      this.funcoes.set(funcoes);
      const id = pedido && lista.some((c) => c.id === pedido) ? pedido : lista[0]?.id;
      if (id) await this.selecionarCulto(id);
    } catch (e) {
      this.erroGeral(e);
    } finally {
      this.carregando.set(false);
    }
  }

  async selecionarCulto(id: string) {
    this.cultoId.set(id);
    this.depSel.set(null);
    this.alerta.set(null);
    this.sucesso.set('');
    this.router.navigate([], { queryParams: { culto: id }, replaceUrl: true });
    await this.recarregarCulto();
  }

  private async recarregarCulto() {
    const c = this.atual();
    if (!c) return;
    const [cds, escalas, sobre, indisp, trocas] = await Promise.all([
      this.data.cultoDepartamentos([c.id]),
      this.data.escalasDosCultos([c.id]),
      this.data.cultosSobrepostos(c.inicio, c.fim),
      this.data.indisponiveisNaData(isoDia(c.inicio)),
      this.data.trocasAbertas().catch(() => []),
    ]);
    this.comTroca.set(new Set(trocas.map((t) => t.escala_id)));
    const outros = sobre.filter((x) => x.id !== c.id);
    const escOutros = await this.data.escalasDosCultos(outros.map((x) => x.id));
    this.cds.set(cds);
    this.escalas.set(escalas);
    this.sobrepostas.set(escOutros.map((e) => ({ ...e, tituloCulto: outros.find((o) => o.id === e.culto_id)?.titulo ?? '' })));
    this.indisponiveis.set(indisp);
  }

  nome(id: string | null): string {
    return this.membros().find((m) => m.id === id)?.nome ?? '—';
  }
  nomeDep(id: string): string {
    return this.deps().find((d) => d.id === id)?.nome ?? '';
  }

  private avaliar(m: Membro, dep: string): Candidato {
    const aqui = this.escalas().find((e) => e.membro_id === m.id);
    if (aqui && aqui.departamento_id === dep) return { membro: m, estado: 'aqui', rotulo: 'Já nesta equipe' };
    if (aqui) return { membro: m, estado: 'conflito', rotulo: `Já em ${this.nomeDep(aqui.departamento_id)}` };
    const fora = this.sobrepostas().find((e) => e.membro_id === m.id);
    if (fora) return { membro: m, estado: 'conflito', rotulo: `Já em ${this.nomeDep(fora.departamento_id)} (${fora.tituloCulto})` };
    if (this.indisponiveis().some((i) => i.membro_id === m.id)) return { membro: m, estado: 'indisponivel', rotulo: 'Indisponível' };
    return { membro: m, estado: 'livre', rotulo: 'Livre' };
  }

  abrirVaga(depId: string) {
    this.depSel.set(depId);
    this.funcaoSel = this.funcoesDoDep()[0]?.nome ?? '';
    this.busca.set('');
    this.alerta.set(null);
  }

  async escalar(c: Candidato) {
    const dep = this.depSelecionado();
    const culto = this.atual();
    if (!dep || !culto) return;
    this.sucesso.set('');
    if (c.estado === 'conflito') {
      this.alerta.set({
        titulo: `Conflito de horário: ${c.membro.nome} não pode entrar em ${dep.nome}`,
        texto: `${c.rotulo.replace('Já em', 'Já está escalado(a) em')} neste horário (${this.rotuloLongo()}). Cada voluntário serve em apenas um departamento por culto.`,
      });
      return;
    }
    if (c.estado === 'indisponivel') {
      this.alerta.set({ titulo: `${c.membro.nome} avisou que não pode servir neste dia`, texto: 'Escolha outra pessoa ou fale com ela antes.' });
      return;
    }
    if (c.estado === 'aqui') return;
    if (!this.funcaoSel.trim()) {
      this.alerta.set({ titulo: 'Escolha a função', texto: 'Informe qual função a pessoa vai exercer.' });
      return;
    }
    try {
      await this.data.adicionarEscala({ culto_id: culto.id, departamento_id: dep.id, membro_id: c.membro.id, funcao: this.funcaoSel.trim() });
      this.alerta.set(null);
      await this.recarregarCulto();
    } catch (e) {
      this.alerta.set({ titulo: 'Não foi possível escalar', texto: mensagemErro(e) });
      await this.recarregarCulto();
    }
  }

  async remover(e: Escala) {
    try {
      await this.data.removerEscala(e.id);
      await this.recarregarCulto();
    } catch (err) {
      this.erroGeral(err);
    }
  }

  /** Copia a escala do último culto no mesmo dia da semana e horário. */
  async copiarAnterior() {
    const c = this.atual();
    if (!c) return;
    this.sucesso.set('');
    try {
      const dia = isoDia(c.inicio);
      const anteriores = await this.data.cultosEntre(inicioDoDia(somarDias(dia, -35)), c.inicio);
      const mesmo = anteriores
        .filter((x) => x.tipo === c.tipo && isoHora(x.inicio) === isoHora(c.inicio)
          && new Date(x.inicio).getUTCDay() === new Date(c.inicio).getUTCDay())
        .pop();
      if (!mesmo) {
        this.alerta.set({ titulo: 'Nada para copiar', texto: 'Não encontrei um culto anterior no mesmo dia e horário.' });
        return;
      }
      const editaveis = new Set(this.depsDoCulto().filter((d) => d.editavel).map((d) => d.dep.id));
      const origem = (await this.data.escalasDosCultos([mesmo.id])).filter((e) => editaveis.has(e.departamento_id));
      let copiadas = 0;
      let puladas = 0;
      for (const e of origem) {
        const m = this.membros().find((x) => x.id === e.membro_id);
        if (!m || this.avaliar(m, e.departamento_id).estado !== 'livre') { puladas++; continue; }
        try {
          await this.data.adicionarEscala({ culto_id: c.id, departamento_id: e.departamento_id, membro_id: e.membro_id, funcao: e.funcao });
          copiadas++;
          await this.recarregarCulto();
        } catch { puladas++; }
      }
      this.sucesso.set(`${copiadas} pessoa(s) copiada(s) de ${diaMes(mesmo.inicio)}.` + (puladas ? ` ${puladas} pulada(s) por conflito ou indisponibilidade.` : ''));
    } catch (e) {
      this.erroGeral(e);
    }
  }

  /** Monta a mensagem para mandar no grupo do WhatsApp (grátis). */
  async avisarEquipe() {
    const c = this.atual();
    if (!c) return;
    const blocos = this.depsDoCulto()
      .filter((d) => d.editavel && d.escalas.length)
      .map((d) => `*${d.dep.nome}*\n` + d.escalas.map((e) => `• ${this.nome(e.membro_id)} — ${e.funcao}`).join('\n'));
    const texto =
      `🙌 *Escala — ${c.titulo}*\n📅 ${this.rotuloLongo()}\n\n${blocos.join('\n\n')}\n\n` +
      `Confirme sua presença no app: ${window.location.origin}/minhas-escalas`;
    try { await navigator.clipboard.writeText(texto); } catch { /* sem permissão de área de transferência */ }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
    this.sucesso.set('Mensagem copiada. Escolha o grupo no WhatsApp e envie.');
  }

  private erroGeral(e: unknown) {
    this.alerta.set({ titulo: 'Algo deu errado', texto: mensagemErro(e) });
  }
}

const ordem: Record<Candidato['estado'], number> = { livre: 0, aqui: 1, conflito: 2, indisponivel: 3 };
