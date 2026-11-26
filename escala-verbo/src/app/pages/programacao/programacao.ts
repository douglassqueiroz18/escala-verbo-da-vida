import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Culto, CultoDepartamento, Departamento, Escala, TIPOS, TipoCulto } from '../../core/models';
import { dataLonga, hora, hoje, inicioDoDia, isoDia, OFFSET, somarDias } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

interface Cobertura { nome: string; escalados: number; vagas: number }

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-programacao',
  imports: [RouterLink, AjudaTela],
  templateUrl: './programacao.html',
  styleUrl: './programacao.scss',
})
export class Programacao implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);

  protected mes = signal(hoje().slice(0, 7)); // "2026-12"
  protected filtro = signal<'todos' | 'culto' | 'evento'>('todos');
  protected diaSel = signal(hoje());
  protected cultos = signal<Culto[]>([]);
  protected cds = signal<CultoDepartamento[]>([]);
  protected escalas = signal<Escala[]>([]);
  protected deps = signal<Departamento[]>([]);
  protected erro = signal('');

  protected semana = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  protected hora = hora;
  protected tipoNome = (t: TipoCulto) => TIPOS.find((x) => x.valor === t)?.nome ?? t;

  protected tituloMes = computed(() =>
    new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${this.mes()}-15T12:00:00Z`)),
  );

  /** Dias exibidos no calendário (semanas completas). */
  protected dias = computed(() => {
    const primeiro = `${this.mes()}-01`;
    const dow = new Date(`${primeiro}T12:00:00${OFFSET}`).getUTCDay();
    const inicio = somarDias(primeiro, -dow);
    const [a, m] = this.mes().split('-').map(Number);
    const diasNoMes = new Date(Date.UTC(a!, m!, 0)).getUTCDate();
    const total = Math.ceil((dow + diasNoMes) / 7) * 7;
    return Array.from({ length: total }, (_, i) => somarDias(inicio, i));
  });

  protected visiveis = computed(() => {
    const f = this.filtro();
    if (f === 'todos') return this.cultos();
    if (f === 'culto') return this.cultos().filter((c) => c.tipo === 'culto');
    return this.cultos().filter((c) => c.tipo !== 'culto');
  });

  protected porDia = computed(() => {
    const mapa = new Map<string, Culto[]>();
    for (const c of this.visiveis()) {
      const d = isoDia(c.inicio);
      mapa.set(d, [...(mapa.get(d) ?? []), c]);
    }
    return mapa;
  });

  protected doDia = computed(() => this.porDia().get(this.diaSel()) ?? []);
  protected diaSelLongo = computed(() => dataLonga(`${this.diaSel()}T12:00:00${OFFSET}`));

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      const d = this.dias();
      const [cultos, deps] = await Promise.all([
        this.data.cultosEntre(inicioDoDia(d[0]!), inicioDoDia(somarDias(d[d.length - 1]!, 1))),
        this.data.departamentos(),
      ]);
      const ids = cultos.map((c) => c.id);
      const [cds, escalas] = await Promise.all([this.data.cultoDepartamentos(ids), this.data.escalasDosCultos(ids)]);
      this.cultos.set(cultos);
      this.deps.set(deps);
      this.cds.set(cds);
      this.escalas.set(escalas);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  mudarMes(delta: number) {
    const [a, m] = this.mes().split('-').map(Number);
    const d = new Date(Date.UTC(a!, m! - 1 + delta, 1));
    this.mes.set(d.toISOString().slice(0, 7));
    this.diaSel.set(`${this.mes()}-01`);
    this.carregar();
  }

  cobertura(c: Culto): Cobertura[] {
    return this.cds()
      .filter((x) => x.culto_id === c.id)
      .map((x) => ({
        nome: this.deps().find((d) => d.id === x.departamento_id)?.nome ?? '—',
        vagas: x.vagas,
        escalados: this.escalas().filter(
          (e) => e.culto_id === c.id && e.departamento_id === x.departamento_id && e.status !== 'recusado',
        ).length,
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }

  percentual(c: Culto): number {
    const cob = this.cobertura(c);
    const vagas = cob.reduce((s, x) => s + x.vagas, 0);
    if (!vagas) return 0;
    const ok = cob.reduce((s, x) => s + Math.min(x.escalados, x.vagas), 0);
    return Math.round((ok / vagas) * 100);
  }

  min(a: number, b: number) {
    return Math.min(a, b);
  }
  ehMes(d: string) {
    return d.startsWith(this.mes());
  }
  numDia(d: string) {
    return Number(d.slice(8));
  }
}
