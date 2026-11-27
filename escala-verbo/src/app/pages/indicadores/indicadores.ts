import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DataService } from '../../core/data.service';
import { AuthService } from '../../core/auth.service';
import { Culto, CultoDepartamento, Departamento, Escala, Membro, MembroDepartamento } from '../../core/models';
import { diaMes, hora, hoje, iniciais, inicioDoDia, semanaCurta, somarDias } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { AjudaTela } from '../../shared/ajuda';

type Periodo = 'mes' | '3m';
interface Linha { nome: string; valor: number; total: number; pct: number; detalhe?: string }

const DIA = 864e5;

@Component({
  selector: 'app-indicadores',
  imports: [RouterLink, AjudaTela],
  templateUrl: './indicadores.html',
  styleUrl: './indicadores.scss',
})
export class Indicadores implements OnInit {
  private data = inject(DataService);
  private auth = inject(AuthService);

  /** Liderança vê todos os times; o coordenador vê só o(s) time(s) que coordena. */
  protected visaoGeral = computed(() => this.auth.acessoGestao());
  protected meusTimes = signal<string[]>([]);

  protected periodo = signal<Periodo>('mes');
  protected carregando = signal(true);
  protected erro = signal('');

  protected cultos = signal<Culto[]>([]);
  protected escalas = signal<Escala[]>([]);
  protected cds = signal<CultoDepartamento[]>([]);
  protected deps = signal<Departamento[]>([]);
  protected membros = signal<Membro[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);

  protected iniciais = iniciais; protected hora = hora; protected diaMes = diaMes; protected semanaCurta = semanaCurta;

  // ---------- Janelas de tempo ----------
  private agora = new Date();
  private agoraIso = this.agora.toISOString();
  private daqui30 = new Date(this.agora.getTime() + 30 * DIA).toISOString();
  private ha30 = new Date(this.agora.getTime() - 30 * DIA).toISOString();

  protected inicioPeriodo = computed(() => {
    const h = hoje();
    return this.periodo() === 'mes' ? inicioDoDia(`${h.slice(0, 7)}-01`) : inicioDoDia(somarDias(h, -90));
  });
  protected nomePeriodo = computed(() => (this.periodo() === 'mes' ? 'este mês' : 'últimos 3 meses'));

  private cultoPorId = computed(() => new Map(this.cultos().map((c) => [c.id, c])));
  private validas = computed(() => this.escalas().filter((e) => e.status !== 'recusado'));

  /** Cultos dos próximos 30 dias e escalas deles. */
  private futuros = computed(() => this.cultos().filter((c) => c.inicio >= this.agoraIso && c.inicio < this.daqui30));
  /** Cultos do período escolhido que já aconteceram. */
  private passados = computed(() => this.cultos().filter((c) => c.inicio >= this.inicioPeriodo() && c.inicio < this.agoraIso));

  private escalasDe(cultos: Culto[], so = this.escalas()) {
    const ids = new Set(cultos.map((c) => c.id));
    return so.filter((e) => ids.has(e.culto_id));
  }

  /** Vagas e preenchidas por (culto, time). */
  private cobertura(cultos: Culto[]) {
    const ids = new Set(cultos.map((c) => c.id));
    const cont = new Map<string, number>();
    for (const e of this.validas()) if (ids.has(e.culto_id)) {
      const k = e.culto_id + '|' + e.departamento_id;
      cont.set(k, (cont.get(k) ?? 0) + 1);
    }
    return this.cds().filter((x) => ids.has(x.culto_id) && x.vagas > 0).map((x) => ({
      ...x, preenchidas: Math.min(cont.get(x.culto_id + '|' + x.departamento_id) ?? 0, x.vagas),
    }));
  }

  // ---------- 1. Saúde das escalas (próximos 30 dias) ----------
  protected saude = computed(() => {
    const cob = this.cobertura(this.futuros());
    const vagas = cob.reduce((s, x) => s + x.vagas, 0);
    const preenchidas = cob.reduce((s, x) => s + x.preenchidas, 0);
    const esc = this.escalasDe(this.futuros(), this.validas());
    const confirmadas = esc.filter((e) => e.status === 'confirmado').length;
    return {
      vagas, preenchidas, pct: pct(preenchidas, vagas),
      escaladas: esc.length, confirmadas, pctConf: pct(confirmadas, esc.length),
      cultos: new Set(cob.map((x) => x.culto_id)).size,
    };
  });

  protected porTime = computed<Linha[]>(() => {
    const cob = this.cobertura(this.futuros());
    return this.deps()
      .map((d) => {
        const l = cob.filter((x) => x.departamento_id === d.id);
        const total = l.reduce((s, x) => s + x.vagas, 0);
        const valor = l.reduce((s, x) => s + x.preenchidas, 0);
        return { nome: d.nome, valor, total, pct: pct(valor, total) };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => a.pct - b.pct || a.nome.localeCompare(b.nome));
  });

  protected incompletos = computed(() => {
    const cob = this.cobertura(this.futuros());
    return this.futuros()
      .map((c) => {
        const l = cob.filter((x) => x.culto_id === c.id);
        const vagas = l.reduce((s, x) => s + x.vagas, 0);
        const abertas = vagas - l.reduce((s, x) => s + x.preenchidas, 0);
        const times = l.filter((x) => x.preenchidas < x.vagas)
          .map((x) => this.deps().find((d) => d.id === x.departamento_id)?.nome ?? '').filter(Boolean);
        return { culto: c, vagas, abertas, times };
      })
      .filter((x) => x.abertas > 0)
      .sort((a, b) => a.culto.inicio.localeCompare(b.culto.inicio));
  });

  // ---------- 2. Pessoas ----------
  protected servindo = computed(() => {
    const cont = new Map<string, number>();
    for (const e of this.escalasDe(this.passados(), this.validas())) cont.set(e.membro_id, (cont.get(e.membro_id) ?? 0) + 1);
    return cont;
  });
  protected ativos = computed(() => this.servindo().size);
  protected ranking = computed(() => {
    const cont = this.servindo();
    const media = cont.size ? [...cont.values()].reduce((s, v) => s + v, 0) / cont.size : 0;
    const max = Math.max(1, ...cont.values());
    return [...cont.entries()]
      .map(([id, n]) => ({ membro: this.membros().find((m) => m.id === id), n, pct: (n / max) * 100, carga: n >= Math.max(4, media * 2) }))
      .filter((x) => x.membro)
      .sort((a, b) => b.n - a.n || a.membro!.nome.localeCompare(b.membro!.nome))
      .slice(0, 10);
  });
  protected mediaPorPessoa = computed(() => {
    const v = [...this.servindo().values()];
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
  });

  /** Gente de alguma equipe que não serve há mais de 30 dias. */
  protected parados = computed(() => {
    const recentes = new Set(this.validas()
      .filter((e) => { const c = this.cultoPorId().get(e.culto_id); return c && c.inicio >= this.ha30 && c.inicio < this.agoraIso; })
      .map((e) => e.membro_id));
    const futuros = new Set(this.escalasDe(this.futuros(), this.validas()).map((e) => e.membro_id));
    const naEquipe = new Set(this.equipes().map((e) => e.membro_id));
    return this.membros()
      .filter((m) => m.ativo && naEquipe.has(m.id) && !recentes.has(m.id))
      .map((m) => ({
        membro: m,
        times: this.equipes().filter((e) => e.membro_id === m.id)
          .map((e) => this.deps().find((d) => d.id === e.departamento_id)?.nome ?? '').filter(Boolean).join(', '),
        temFutura: futuros.has(m.id),
      }))
      .sort((a, b) => Number(a.temFutura) - Number(b.temFutura) || a.membro.nome.localeCompare(b.membro.nome));
  });

  protected novos = computed(() => {
    const daEquipe = new Set(this.equipes().map((e) => e.membro_id));
    return this.membros().filter((m) => m.criado_em && m.criado_em >= this.inicioPeriodo()
      && (this.visaoGeral() || daEquipe.has(m.id)));
  });

  // ---------- 3. Confiabilidade ----------
  /** % de "Não posso ir" por time (período + próximos 30 dias). */
  protected recusas = computed<Linha[]>(() => {
    const cultos = this.cultos().filter((c) => c.inicio >= this.inicioPeriodo() && c.inicio < this.daqui30);
    const esc = this.escalasDe(cultos);
    return this.deps()
      .map((d) => {
        const l = esc.filter((e) => e.departamento_id === d.id);
        const valor = l.filter((e) => e.status === 'recusado').length;
        return { nome: d.nome, valor, total: l.length, pct: pct(valor, l.length) };
      })
      .filter((x) => x.total > 0)
      .sort((a, b) => b.pct - a.pct || a.nome.localeCompare(b.nome));
  });
  protected recusaGeral = computed(() => {
    const t = this.recusas().reduce((s, x) => s + x.total, 0);
    return pct(this.recusas().reduce((s, x) => s + x.valor, 0), t);
  });

  /** Quantos dias antes do culto a escala de cada time ficou completa. */
  protected antecedencia = computed(() => {
    const cultos = this.cultos().filter((c) => c.inicio >= this.inicioPeriodo() && c.inicio < this.daqui30);
    const dias: number[] = [];
    for (const x of this.cobertura(cultos)) {
      if (x.preenchidas < x.vagas) continue;
      const datas = this.validas()
        .filter((e) => e.culto_id === x.culto_id && e.departamento_id === x.departamento_id && e.criado_em)
        .map((e) => e.criado_em!).sort();
      const completou = datas[x.vagas - 1];
      const c = this.cultoPorId().get(x.culto_id);
      if (completou && c) dias.push(Math.max(0, (new Date(c.inicio).getTime() - new Date(completou).getTime()) / DIA));
    }
    const media = dias.length ? dias.reduce((s, d) => s + d, 0) / dias.length : null;
    return { media, total: dias.length, comFolga: pct(dias.filter((d) => d >= 3).length, dias.length) };
  });

  // ---------- 4. Por time ----------
  protected cardsTimes = computed(() => {
    const cobF = this.cobertura(this.futuros());
    const escF = this.escalasDe(this.futuros(), this.validas());
    const rec = new Map(this.recusas().map((r) => [r.nome, r]));
    return this.deps().map((d) => {
      const l = cobF.filter((x) => x.departamento_id === d.id);
      const vagas = l.reduce((s, x) => s + x.vagas, 0);
      const ok = l.reduce((s, x) => s + x.preenchidas, 0);
      const e = escF.filter((x) => x.departamento_id === d.id);
      return {
        dep: d,
        coordenador: this.membros().find((m) => m.id === d.coordenador_id)?.nome ?? 'sem coordenador',
        equipe: this.equipes().filter((x) => x.departamento_id === d.id).length,
        pctVagas: vagas ? pct(ok, vagas) : null,
        abertas: vagas - ok,
        pctConf: e.length ? pct(e.filter((x) => x.status === 'confirmado').length, e.length) : null,
        recusa: rec.get(d.nome)?.pct ?? null,
      };
    });
  });

  ngOnInit() {
    this.carregar();
  }

  mudarPeriodo(p: Periodo) {
    this.periodo.set(p);
    this.carregar();
  }

  async carregar() {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const de = this.inicioPeriodo() < this.ha30 ? this.inicioPeriodo() : this.ha30;
      const [cultos, deps, membros, equipes] = await Promise.all([
        this.data.cultosEntre(de, this.daqui30),
        this.data.departamentos(),
        this.data.membros(),
        this.data.equipes(),
      ]);
      const ids = cultos.map((c) => c.id);
      let [escalas, cds] = await Promise.all([this.data.escalasDosCultos(ids), this.data.cultoDepartamentos(ids)]);
      let meusDeps = deps;
      let minhasEquipes = equipes;
      if (!this.visaoGeral()) {
        // Coordenador: tudo filtrado para os times que ele coordena
        const eu = this.auth.membro()?.id;
        meusDeps = deps.filter((d) => d.coordenador_id === eu);
        const ok = new Set(meusDeps.map((d) => d.id));
        escalas = escalas.filter((e) => ok.has(e.departamento_id));
        cds = cds.filter((x) => ok.has(x.departamento_id));
        minhasEquipes = equipes.filter((x) => ok.has(x.departamento_id));
      }
      this.meusTimes.set(meusDeps.map((d) => d.nome));
      this.cultos.set(cultos); this.deps.set(meusDeps); this.membros.set(membros);
      this.equipes.set(minhasEquipes); this.escalas.set(escalas); this.cds.set(cds);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  dias(n: number | null) {
    if (n === null) return '—';
    return n < 1 ? 'menos de 1 dia' : `${n.toFixed(n < 10 ? 1 : 0).replace('.', ',')} dias`;
  }
}

function pct(a: number, b: number) {
  return b ? Math.round((a / b) * 100) : 0;
}
