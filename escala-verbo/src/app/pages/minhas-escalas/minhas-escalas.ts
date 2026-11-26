import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { EscalaComCulto, Indisponibilidade } from '../../core/models';
import { dataLonga, hoje } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { EscalaItem } from '../../shared/escala-item';
import { AtivarNotificacoes } from '../../shared/ativar-notificacoes';

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-minhas-escalas',
  imports: [FormsModule, EscalaItem, AtivarNotificacoes, AjudaTela],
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
      @if (erro()) { <div class="alert alert-danger"><span class="icone">!</span>{{ erro() }}</div> }

      <div class="row stack-md">
        <section class="card grow">
          @if (carregando()) {
            <div class="carregando">Carregando...</div>
          } @else {
            @for (e of lista(); track e.id) {
              <app-escala-item [escala]="e" [mostrarSempre]="true" (mudou)="carregar()" />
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
      const [e, a] = await Promise.all([this.data.minhasEscalas(id), this.data.minhasIndisponibilidades(id)]);
      this.escalas.set(e);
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
}
