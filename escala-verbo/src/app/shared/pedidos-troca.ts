import { Component, inject, input, output, signal } from '@angular/core';
import { DataService } from '../core/data.service';
import { TrocaCompleta } from '../core/models';
import { mensagemErro } from '../core/supabase.service';
import { diaMes, hora, semanaLonga } from '../core/datas';

/** Pedidos de troca que a pessoa pode aceitar. */
@Component({
  selector: 'app-pedidos-troca',
  template: `
    @if (pedidos().length) {
      <section class="card destaque" id="trocas">
        <div class="col gap-4">
          <h3 class="title">🔄 Pedidos de troca para você</h3>
          <span class="caption muted">Ao aceitar, a escala passa a ser sua e quem pediu fica liberado.</span>
        </div>
        @for (t of pedidos(); track t.id) {
          <div class="box col gap-8">
            <span><span class="strong">{{ t.solicitante.nome }}</span>
              <span class="muted"> {{ t.substituto_id ? 'pediu para você cobrir' : 'pediu troca para a equipe' }}</span></span>
            <span class="caption">
              {{ t.escala.departamento.nome }} · {{ t.escala.funcao }} · {{ t.escala.culto.titulo }},
              {{ semanaLonga(t.escala.culto.inicio) }} {{ diaMes(t.escala.culto.inicio) }} às {{ hora(t.escala.culto.inicio) }}
            </span>
            @if (t.mensagem) { <span class="caption muted">“{{ t.mensagem }}”</span> }
            <div class="row gap-8 wrap">
              <button class="btn btn-primary btn-sm" (click)="aceitar(t)" [disabled]="ocupado()">Aceitar e assumir</button>
              @if (t.substituto_id) {
                <button class="btn btn-ghost btn-sm" (click)="recusar(t)" [disabled]="ocupado()">Não posso</button>
              }
            </div>
          </div>
        }
        @if (erro()) { <span class="caption c-danger">{{ erro() }}</span> }
      </section>
    }
  `,
  styles: `.destaque { border-color: rgba(255, 107, 26, .5); }`,
})
export class PedidosTroca {
  private data = inject(DataService);
  readonly pedidos = input.required<TrocaCompleta[]>();
  readonly mudou = output<void>();
  protected ocupado = signal(false);
  protected erro = signal('');
  protected hora = hora; protected diaMes = diaMes; protected semanaLonga = semanaLonga;

  aceitar(t: TrocaCompleta) {
    this.executar(() => this.data.aceitarTroca(t.id));
  }
  recusar(t: TrocaCompleta) {
    this.executar(() => this.data.recusarTroca(t.id));
  }

  private async executar(f: () => Promise<unknown>) {
    this.ocupado.set(true);
    this.erro.set('');
    try {
      await f();
      this.mudou.emit();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.ocupado.set(false);
    }
  }
}
