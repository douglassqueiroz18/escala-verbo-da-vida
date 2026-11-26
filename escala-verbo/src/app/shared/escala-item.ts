import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DataService } from '../core/data.service';
import { EscalaComCulto, STATUS_NOME } from '../core/models';
import { mensagemErro } from '../core/supabase.service';
import { hora, dia, semanaCurta, semanaLonga, diaMes, isoDia, hoje } from '../core/datas';

/** Linha de escala com os botões Confirmar / Não posso ir. */
@Component({
  selector: 'app-escala-item',
  imports: [FormsModule],
  template: `
    @let e = escala();
    <div class="list-row" [class.hl]="ehHoje()">
      <div class="date-blk" [class.hl]="ehHoje()">
        <span class="overline">{{ semanaCurta(e.culto.inicio) }}</span>
        <span class="num">{{ dia(e.culto.inicio) }}</span>
      </div>
      <div class="col gap-4 grow">
        <span class="strong">{{ e.culto.titulo }}</span>
        <span class="caption muted">
          {{ ehHoje() ? 'Hoje' : semanaLonga(e.culto.inicio) + ', ' + diaMes(e.culto.inicio) }}
          · {{ hora(e.culto.inicio) }} · {{ e.departamento.nome }} · {{ e.funcao }}
        </span>
        @if (e.status === 'recusado' && e.motivo_recusa) {
          <span class="caption c-danger">Motivo: {{ e.motivo_recusa }}</span>
        }
      </div>
      <span class="badge b-{{ e.status }}">{{ STATUS_NOME[e.status] }}</span>
    </div>

    @if (podeResponder()) {
      @if (recusando()) {
        <div class="row gap-8 wrap acoes">
          <input class="input grow" placeholder="Motivo (opcional)" [(ngModel)]="motivo" />
          <button class="btn btn-danger btn-sm" (click)="responder('recusado')" [disabled]="salvando()">Confirmar que não posso</button>
          <button class="btn btn-ghost btn-sm" (click)="recusando.set(false)">Cancelar</button>
        </div>
      } @else if (e.status !== 'confirmado' || mostrarSempre()) {
        <div class="row gap-8 acoes">
          @if (e.status !== 'confirmado') {
            <button class="btn btn-primary btn-sm" (click)="responder('confirmado')" [disabled]="salvando()">Confirmar presença</button>
          }
          @if (e.status !== 'recusado') {
            <button class="btn btn-secondary btn-sm" (click)="recusando.set(true)">Não posso ir</button>
          }
        </div>
      }
    }
    @if (erro()) { <span class="caption c-danger acoes">{{ erro() }}</span> }
  `,
  styles: `.acoes { padding: 0 10px 10px 80px; } @media (max-width: 720px) { .acoes { padding-left: 10px; } }`,
})
export class EscalaItem {
  private data = inject(DataService);
  readonly escala = input.required<EscalaComCulto>();
  readonly mostrarSempre = input(false);
  readonly mudou = output<void>();

  protected recusando = signal(false);
  protected salvando = signal(false);
  protected erro = signal('');
  protected motivo = '';

  protected STATUS_NOME = STATUS_NOME;
  protected hora = hora; protected dia = dia; protected semanaCurta = semanaCurta;
  protected semanaLonga = semanaLonga; protected diaMes = diaMes;

  ehHoje() {
    return isoDia(this.escala().culto.inicio) === hoje();
  }
  podeResponder() {
    return new Date(this.escala().culto.fim) > new Date();
  }

  async responder(status: 'confirmado' | 'recusado') {
    this.salvando.set(true);
    this.erro.set('');
    try {
      const r = await this.data.responderEscala(this.escala().id, status, status === 'recusado' ? this.motivo || null : null);
      if (r === 'fila') this.erro.set('Sem internet: sua resposta será enviada quando a conexão voltar.');
      this.recusando.set(false);
      this.mudou.emit();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.salvando.set(false);
    }
  }
}
