import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { EscalaComCulto, Indisponibilidade, Membro, MembroDepartamento, TrocaCompleta } from '../../core/models';
import { dataLonga, hoje } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { EscalaItem } from '../../shared/escala-item';
import { AtivarNotificacoes } from '../../shared/ativar-notificacoes';
import { PedidosTroca } from '../../shared/pedidos-troca';
import { baixarIcs } from '../../core/agenda';

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-minhas-escalas',
  imports: [FormsModule, EscalaItem, AtivarNotificacoes, AjudaTela, PedidosTroca],
  template: `
    <div class="page">
      <header class="page-header">
        <div class="col gap-4">
          <span class="overline">Voluntário</span>
          <h1 class="display-l">Minhas escalas</h1>
      <app-ajuda tela="minhas-escalas" />
        </div>
        <div class="seg">
          <button [class.on]="aba() === 'proximas'" (click)="aba.set('proximas')">Próximas</button>
          <button [class.on]="aba() === 'historico'" (click)="aba.set('historico')">Histórico</button>
        </div>
      </header>

      <app-ativar-notificacoes [mostrarSempre]="true" />
      <app-pedidos-troca [pedidos]="paraMim()" (mudou)="carregar()" />
      @if (erro()) { <div class="alert alert-danger"><span class="icone">!</span>{{ erro() }}</div> }

      <div class="row stack-md">
        <section class="card grow">
          @if (carregando()) {
            <div class="carregando">Carregando...</div>
          } @else {
            @if (aba() === 'proximas' && lista().length) {
              <div class="row between center wrap gap-8">
                <span class="caption muted">{{ lista().length }} escala(s) pela frente</span>
                <button class="btn btn-ghost btn-sm" (click)="todasNaAgenda()">📅 Todas na agenda (.ics)</button>
              </div>
            }
            @for (e of lista(); track e.id) {
              <app-escala-item [escala]="e" [mostrarSempre]="true" [troca]="minhaTroca(e.id)"
                               [nomeSubstituto]="nomeSub(e.id)" (mudou)="carregar()" />
              <div class="divider"></div>
            } @empty {
              <div class="vazio">{{ aba() === 'proximas' ? 'Nenhuma escala futura.' : 'Nenhuma escala passada.' }}</div>
            }
          }
        </section>

        <section class="card side" id="ausencias">
          <h3 class="title">Dias que não posso servir</h3>
          <p class="caption muted" style="margin:0">Avise com antecedência. Seu coordenador vê esses dias quando monta a escala.</p>
          <form class="col" (ngSubmit)="adicionar()">
            <label class="field"><span>Data</span><input type="date" name="data" [(ngModel)]="novaData" [min]="hoje" required /></label>
            <label class="field"><span>Motivo (opcional)</span><input name="motivo" [(ngModel)]="novoMotivo" placeholder="Viagem, trabalho..." /></label>
            <button class="btn btn-secondary" [disabled]="!novaData">Adicionar</button>
          </form>
          @for (i of ausencias(); track i.id) {
            <div class="row between center box">
              <span class="col gap-4">
                <span class="strong">{{ dataLonga(i.data + 'T12:00:00-04:00') }}</span>
                @if (i.motivo) { <span class="caption muted">{{ i.motivo }}</span> }
              </span>
              <button class="link" (click)="remover(i.id)">Remover</button>
            </div>
          }
        </section>
      </div>
    </div>
  `,
})
export class MinhasEscalas implements OnInit {
  private auth = inject(AuthService);
  private data = inject(DataService);

  protected aba = signal<'proximas' | 'historico'>('proximas');
  protected escalas = signal<EscalaComCulto[]>([]);
  protected trocas = signal<TrocaCompleta[]>([]);
  protected equipes = signal<MembroDepartamento[]>([]);
  protected membros = signal<Membro[]>([]);

  /** Pedidos que eu posso aceitar: feitos para mim, ou abertos para uma equipe minha num culto em que não sirvo. */
  protected paraMim = computed(() => {
    const eu = this.auth.membro()?.id;
    const meusTimes = new Set(this.equipes().filter((x) => x.membro_id === eu).map((x) => x.departamento_id));
    const meusCultos = new Set(this.escalas().map((e) => e.culto_id));
    return this.trocas().filter((t) => t.solicitante_id !== eu && (
      t.substituto_id === eu
      || (!t.substituto_id && meusTimes.has(t.escala.departamento_id) && !meusCultos.has(t.escala.culto_id))));
  });
  protected ausencias = signal<Indisponibilidade[]>([]);
  protected carregando = signal(true);
  protected erro = signal('');
  protected novaData = '';
  protected novoMotivo = '';
  protected hoje = hoje();
  protected dataLonga = dataLonga;

  protected lista = computed(() => {
    const agora = new Date().toISOString();
    return this.aba() === 'proximas'
      ? this.escalas().filter((e) => e.culto.fim > agora)
      : this.escalas().filter((e) => e.culto.fim <= agora).reverse();
  });

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    if (!this.auth.membro()) await this.auth.carregarMembro();
    const id = this.auth.membro()?.id;
    if (!id) return;
    try {
      const [e, a, t, eq, m] = await Promise.all([
        this.data.minhasEscalas(id), this.data.minhasIndisponibilidades(id),
        this.data.trocasAbertas().catch(() => []), this.data.equipes(), this.data.membros(),
      ]);
      this.escalas.set(e);
      this.trocas.set(t); this.equipes.set(eq); this.membros.set(m);
      this.ausencias.set(a.filter((x) => x.data >= this.hoje));
    } catch (err) {
      this.erro.set(mensagemErro(err));
    } finally {
      this.carregando.set(false);
    }
  }

  async adicionar() {
    try {
      await this.data.adicionarIndisponibilidade(this.novaData, this.novoMotivo);
      this.novaData = '';
      this.novoMotivo = '';
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  async remover(id: string) {
    try {
      await this.data.removerIndisponibilidade(id);
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  minhaTroca(escalaId: string) {
    return this.trocas().find((t) => t.escala_id === escalaId && t.solicitante_id === this.auth.membro()?.id) ?? null;
  }
  nomeSub(escalaId: string) {
    const t = this.minhaTroca(escalaId);
    return t?.substituto_id ? (this.membros().find((m) => m.id === t.substituto_id)?.nome.split(' ')[0] ?? '') : '';
  }
  todasNaAgenda() {
    baixarIcs(this.lista().filter((e) => e.status !== 'recusado'));
  }
}
