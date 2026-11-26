import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Departamento, Membro, nomeCargo, TipoCulto, TIPOS } from '../../core/models';
import { isoDia, isoHora, juntar, somarDias, hoje } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

interface DepForm { dep: Departamento; marcado: boolean; vagas: number }

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-evento-form',
  imports: [FormsModule, RouterLink, AjudaTela],
  templateUrl: './evento-form.html',
  styleUrl: './evento-form.scss',
})
export class EventoForm implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);
  private router = inject(Router);

  /** :id na URL (vazio = novo) */
  readonly id = input<string>();

  protected TIPOS = TIPOS;
  protected tipo: TipoCulto = 'evento';
  protected titulo = '';
  protected dataEv = somarDias(hoje(), 7);
  protected inicio = '19:00';
  protected fim = '21:00';
  protected local = 'Templo · Av. Baldomero Leituga, 3700';
  protected prazo = '';
  protected descricao = '';
  protected deps = signal<DepForm[]>([]);
  protected membros = signal<Membro[]>([]);
  protected criadoPor = signal<string | null>(null);

  protected salvando = signal(false);
  protected erro = signal('');

  ngOnInit() {
    this.carregar();
  }

  private async carregar() {
    try {
      const [deps, membros] = await Promise.all([this.data.departamentos(), this.data.membros()]);
      this.membros.set(membros);
      const id = this.id();
      let vagas = new Map<string, number>();
      let marcadosPadrao = true;
      if (id) {
        const c = await this.data.culto(id);
        if (!c) { this.erro.set('Evento não encontrado.'); return; }
        this.tipo = c.tipo; this.titulo = c.titulo;
        this.dataEv = isoDia(c.inicio); this.inicio = isoHora(c.inicio); this.fim = isoHora(c.fim);
        this.local = c.local ?? ''; this.prazo = c.prazo_escala ?? ''; this.descricao = c.descricao ?? '';
        this.criadoPor.set(c.criado_por);
        const cds = await this.data.cultoDepartamentos([id]);
        vagas = new Map(cds.map((x) => [x.departamento_id, x.vagas]));
        marcadosPadrao = false;
      }
      this.deps.set(deps.map((d) => ({
        dep: d,
        marcado: id ? vagas.has(d.id) : marcadosPadrao && d.vagas_padrao > 0,
        vagas: vagas.get(d.id) ?? d.vagas_padrao,
      })));
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  nome(id: string | null) {
    return this.membros().find((m) => m.id === id)?.nome ?? '—';
  }
  coordenador(d: Departamento) {
    return d.coordenador_id ? this.nome(d.coordenador_id) : 'sem coordenador';
  }
  quemSou() {
    const m = this.auth.membro();
    return m ? `${m.nome} · ${nomeCargo(m.cargo)}` : '';
  }
  alternar(d: DepForm) {
    this.deps.update((l) => l.map((x) => (x === d ? { ...x, marcado: !x.marcado } : x)));
  }
  mudarVagas(d: DepForm, v: number) {
    this.deps.update((l) => l.map((x) => (x === d ? { ...x, vagas: Math.max(0, Number(v) || 0) } : x)));
  }

  async salvar() {
    this.erro.set('');
    if (!this.titulo.trim()) return this.erro.set('Informe o nome do evento.');
    if (this.fim <= this.inicio) return this.erro.set('O horário de término precisa ser depois do início.');
    this.salvando.set(true);
    try {
      await this.data.salvarCulto(
        {
          id: this.id() || undefined,
          tipo: this.tipo,
          titulo: this.titulo.trim(),
          inicio: juntar(this.dataEv, this.inicio),
          fim: juntar(this.dataEv, this.fim),
          local: this.local || null,
          prazo_escala: this.prazo || null,
          descricao: this.descricao || null,
        },
        this.deps().filter((d) => d.marcado).map((d) => ({ departamento_id: d.dep.id, vagas: d.vagas })),
      );
      this.router.navigateByUrl('/programacao');
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  async excluir() {
    const id = this.id();
    if (!id || !confirm('Excluir este evento? As escalas dele também serão apagadas.')) return;
    try {
      await this.data.excluirCulto(id);
      this.router.navigateByUrl('/eventos');
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }
}
