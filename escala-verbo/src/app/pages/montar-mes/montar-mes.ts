import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import {
  Culto, CultoDepartamento, Departamento, Escala, Funcao, Indisponibilidade, Membro, MembroDepartamento, STATUS_NOME,
} from '../../core/models';
import { diaMes, hora, hoje, iniciais, inicioDoDia, isoDia, semanaCurta, somarDias } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { AjudaTela } from '../../shared/ajuda';

interface Sugestao { culto_id: string; membro_id: string; funcao: string }

@Component({
  selector: 'app-montar-mes',
  imports: [FormsModule, RouterLink, AjudaTela],
  templateUrl: './montar-mes.html',
  styleUrl: './montar-mes.scss',
})
export class MontarMes implements OnInit {
  private auth = inject(AuthService);
  private data = inject(DataService);

  protected meses = Array.from({ length: 3 }, (_, i) => {
    const [a, m] = hoje().split('-').map(Number);
    const d = new Date(Date.UTC(a!, m! - 1 + i, 15));
    return { valor: d.toISOString().slice(0, 7), nome: new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) };
  });
  protected mes = signal(this.meses[0]!.valor);
  protected depId = signal('');

  protected deps = signal<Departamento[]>([]);
  protected membros = signal<Membro[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);
  protected funcoes = signal<Funcao[]>([]);
  protected cultos = signal<Culto[]>([]);
  protected cds = signal<CultoDepartamento[]>([]);
  protected escalas = signal<Escala[]>([]);
  protected historico = signal<Escala[]>([]);
  protected indisp = signal<Indisponibilidade[]>([]);
  protected sugestoes = signal<Sugestao[]>([]);

  protected carregando = signal(true);
  protected salvando = signal(false);
  protected erro = signal('');
  protected msg = signal('');
  /** escolha manual por culto: { cultoId: { membro, funcao } } */
  protected escolha: Record<string, { membro: string; funcao: string }> = {};

  protected STATUS_NOME = STATUS_NOME;
  protected iniciais = iniciais; protected hora = hora; protected diaMes = diaMes; protected semanaCurta = semanaCurta;

  /** Times que eu posso escalar */
  protected meusDeps = computed(() => this.deps().filter((d) => this.auth.podeEditarEscala(d, this.membros())));
  protected dep = computed(() => this.deps().find((d) => d.id === this.depId()) ?? null);
  protected funcoesDoDep = computed(() => this.funcoes().filter((f) => f.departamento_id === this.depId()).map((f) => f.nome));
  protected equipe = computed(() => {
    const ids = new Set(this.equipes().filter((e) => e.departamento_id === this.depId()).map((e) => e.membro_id));
    return this.membros().filter((m) => m.ativo && ids.has(m.id)).sort((a, b) => a.nome.localeCompare(b.nome));
  });
  private nome = computed(() => new Map(this.membros().map((m) => [m.id, m.nome])));

  /** Cultos do mês em que este time serve */
  protected linhas = computed(() => {
    const dep = this.depId();
    const vagas = new Map(this.cds().filter((x) => x.departamento_id === dep).map((x) => [x.culto_id, x.vagas]));
    return this.cultos()
      .filter((c) => (vagas.get(c.id) ?? 0) > 0)
      .map((c) => ({
        culto: c,
        vagas: vagas.get(c.id)!,
        escalados: this.escalas().filter((e) => e.culto_id === c.id && e.departamento_id === dep),
        sugeridos: this.sugestoes().filter((s) => s.culto_id === c.id),
        passado: c.inicio < new Date().toISOString(),
      }));
  });

  protected resumo = computed(() => {
    const l = this.linhas().filter((x) => !x.passado);
    const vagas = l.reduce((s, x) => s + x.vagas, 0);
    const ok = l.reduce((s, x) => s + Math.min(x.vagas, x.escalados.filter((e) => e.status !== 'recusado').length), 0);
    return { vagas, ok, abertas: vagas - ok };
  });

  /** quantas vezes cada pessoa serve neste mês (neste time), contando sugestões */
  protected contagem = computed(() => {
    const c = new Map<string, number>();
    for (const e of this.escalas()) if (e.departamento_id === this.depId() && e.status !== 'recusado') c.set(e.membro_id, (c.get(e.membro_id) ?? 0) + 1);
    for (const s of this.sugestoes()) c.set(s.membro_id, (c.get(s.membro_id) ?? 0) + 1);
    return c;
  });

  async ngOnInit() {
    try {
      const [deps, membros, equipes, funcoes] = await Promise.all([
        this.data.departamentos(), this.data.membros(), this.data.equipes(), this.data.funcoes(),
      ]);
      this.deps.set(deps); this.membros.set(membros); this.equipes.set(equipes); this.funcoes.set(funcoes);
      this.depId.set(this.meusDeps()[0]?.id ?? '');
      await this.carregarMes();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async carregarMes() {
    this.sugestoes.set([]);
    this.msg.set('');
    const [a, m] = this.mes().split('-').map(Number);
    const ini = `${this.mes()}-01`;
    const fim = new Date(Date.UTC(a!, m!, 1)).toISOString().slice(0, 10);
    const [cultos, indisp, hist] = await Promise.all([
      this.data.cultosEntre(inicioDoDia(ini), inicioDoDia(fim)),
      this.data.indisponiveisEntre(ini, fim),
      this.data.cultosEntre(inicioDoDia(somarDias(ini, -60)), inicioDoDia(ini)),
    ]);
    const ids = cultos.map((c) => c.id);
    const [cds, escalas, escHist] = await Promise.all([
      this.data.cultoDepartamentos(ids), this.data.escalasDosCultos(ids), this.data.escalasDosCultos(hist.map((c) => c.id)),
    ]);
    this.cultos.set(cultos); this.indisp.set(indisp); this.cds.set(cds); this.escalas.set(escalas); this.historico.set(escHist);
    this.escolha = {};
  }

  async mudar() {
    this.erro.set('');
    try { await this.carregarMes(); } catch (e) { this.erro.set(mensagemErro(e)); }
  }

  nomeDe(id: string) {
    return this.nome().get(id) ?? '?';
  }

  /** Motivo pelo qual a pessoa NÃO pode servir neste culto (ou null se pode). */
  impedimento(membroId: string, c: Culto, extras: Sugestao[] = this.sugestoes()): string | null {
    const ocupado = [
      ...this.escalas().filter((e) => e.membro_id === membroId),
      ...extras.filter((s) => s.membro_id === membroId),
    ];
    for (const o of ocupado) {
      const oc = this.cultos().find((x) => x.id === o.culto_id);
      if (oc && oc.inicio < c.fim && oc.fim > c.inicio) {
        const dep = 'departamento_id' in o ? this.deps().find((d) => d.id === (o as Escala).departamento_id)?.nome : this.dep()?.nome;
        return oc.id === c.id ? `já está em ${dep}` : `já serve em ${oc.titulo}`;
      }
    }
    if (this.indisp().some((i) => i.membro_id === membroId && i.data === isoDia(c.inicio))) return 'avisou que não pode';
    return null;
  }

  /** Função que a pessoa mais exerceu neste time */
  private funcaoPreferida(membroId: string): string | null {
    const cont = new Map<string, number>();
    for (const e of [...this.historico(), ...this.escalas()])
      if (e.membro_id === membroId && e.departamento_id === this.depId()) cont.set(e.funcao, (cont.get(e.funcao) ?? 0) + 1);
    return [...cont.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  /** Preenche as vagas abertas revezando a equipe. */
  sugerir() {
    this.msg.set('');
    const novas: Sugestao[] = [];
    const cont = new Map<string, number>();
    for (const e of this.escalas()) if (e.departamento_id === this.depId() && e.status !== 'recusado') cont.set(e.membro_id, (cont.get(e.membro_id) ?? 0) + 1);
    const ultima = new Map<string, string>();
    for (const e of [...this.historico(), ...this.escalas()]) {
      if (e.departamento_id !== this.depId()) continue;
      const c = this.cultos().find((x) => x.id === e.culto_id);
      if (c && (!ultima.has(e.membro_id) || c.inicio > ultima.get(e.membro_id)!)) ultima.set(e.membro_id, c.inicio);
    }
    for (const l of this.linhas()) {
      if (l.passado) continue;
      let faltam = l.vagas - l.escalados.filter((e) => e.status !== 'recusado').length;
      const usadas = new Set(l.escalados.map((e) => e.funcao));
      while (faltam > 0) {
        const livres = this.equipe().filter((m) => !this.impedimento(m.id, l.culto, novas));
        if (!livres.length) break;
        livres.sort((a, b) => (cont.get(a.id) ?? 0) - (cont.get(b.id) ?? 0)
          || (ultima.get(a.id) ?? '').localeCompare(ultima.get(b.id) ?? '') || a.nome.localeCompare(b.nome));
        const p = livres[0]!;
        const pref = this.funcaoPreferida(p.id);
        const funcao = pref && !usadas.has(pref) ? pref
          : this.funcoesDoDep().find((f) => !usadas.has(f)) ?? pref ?? this.funcoesDoDep()[0] ?? 'Apoio';
        usadas.add(funcao);
        novas.push({ culto_id: l.culto.id, membro_id: p.id, funcao });
        cont.set(p.id, (cont.get(p.id) ?? 0) + 1);
        ultima.set(p.id, l.culto.inicio);
        faltam--;
      }
    }
    this.sugestoes.set(novas);
    if (!novas.length) this.msg.set('Não há vagas abertas, ou ninguém da equipe está livre nesses horários.');
  }

  tirarSugestao(s: Sugestao) {
    this.sugestoes.update((l) => l.filter((x) => x !== s));
  }

  async salvarSugestoes() {
    this.salvando.set(true);
    this.erro.set('');
    let ok = 0;
    const falhas: string[] = [];
    for (const s of this.sugestoes()) {
      try {
        await this.data.adicionarEscala({ culto_id: s.culto_id, departamento_id: this.depId(), membro_id: s.membro_id, funcao: s.funcao });
        ok++;
      } catch (e) {
        falhas.push(mensagemErro(e));
      }
    }
    this.salvando.set(false);
    await this.carregarMes();
    this.msg.set(`${ok} pessoa(s) escalada(s).` + (falhas.length ? ` ${falhas.length} não deram certo: ${falhas[0]}` : ''));
  }

  async adicionar(c: Culto) {
    const x = this.escolha[c.id];
    if (!x?.membro) return;
    const motivo = this.impedimento(x.membro, c, []);
    if (motivo) { this.erro.set(`${this.nomeDe(x.membro)} ${motivo} nesse horário.`); return; }
    this.erro.set('');
    try {
      await this.data.adicionarEscala({ culto_id: c.id, departamento_id: this.depId(), membro_id: x.membro, funcao: x.funcao || this.funcoesDoDep()[0] || 'Apoio' });
      await this.carregarMes();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  async remover(e: Escala) {
    try {
      await this.data.removerEscala(e.id);
      await this.carregarMes();
    } catch (err) {
      this.erro.set(mensagemErro(err));
    }
  }

  escolhaDe(cultoId: string) {
    return (this.escolha[cultoId] ??= { membro: '', funcao: this.funcoesDoDep()[0] ?? '' });
  }
}
