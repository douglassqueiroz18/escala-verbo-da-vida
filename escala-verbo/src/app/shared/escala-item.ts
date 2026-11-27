import { Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';
import { DataService } from '../core/data.service';
import { EscalaComCulto, Membro, STATUS_NOME, Troca } from '../core/models';
import { mensagemErro } from '../core/supabase.service';
import { hora, dia, semanaCurta, semanaLonga, diaMes, isoDia, hoje } from '../core/datas';
import { adicionarAgenda } from '../core/agenda';

/** Linha de escala: Confirmar / Não posso ir / Pedir troca / Agenda. */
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
        @if (troca(); as t) {
          <span class="caption c-primary-2">🔄 Troca pedida {{ t.substituto_id ? 'para ' + nomeSub() : 'para a equipe' }} · aguardando</span>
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
      } @else if (trocando()) {
        <div class="col gap-8 acoes">
          <span class="caption muted">Quem pode te substituir? A pessoa recebe um aviso e, ao aceitar, assume a escala.</span>
          <select class="input" [(ngModel)]="substituto">
            <option value="">Qualquer pessoa da equipe de {{ e.departamento.nome }}</option>
            @for (m of colegas(); track m.id) { <option [value]="m.id">{{ m.nome }}</option> }
          </select>
          <input class="input" placeholder="Recado (opcional)" [(ngModel)]="recado" />
          <div class="row gap-8">
            <button class="btn btn-primary btn-sm" (click)="pedirTroca()" [disabled]="salvando()">Pedir troca</button>
            <button class="btn btn-ghost btn-sm" (click)="trocando.set(false)">Cancelar</button>
          </div>
        </div>
      } @else {
        <div class="row gap-8 wrap acoes">
          @if (e.status !== 'confirmado') {
            <button class="btn btn-primary btn-sm" (click)="responder('confirmado')" [disabled]="salvando()">Confirmar presença</button>
          }
          @if (e.status !== 'recusado' && (e.status !== 'confirmado' || mostrarSempre())) {
            <button class="btn btn-secondary btn-sm" (click)="recusando.set(true)">Não posso ir</button>
          }
          @if (mostrarSempre() && e.status !== 'recusado') {
            @if (troca(); as t) {
              <button class="btn btn-ghost btn-sm" (click)="cancelarTroca(t.id)">Cancelar troca</button>
            } @else {
              <button class="btn btn-ghost btn-sm" (click)="abrirTroca()">🔄 Pedir troca</button>
            }
          }
          @if (mostrarSempre()) {
            <button class="btn btn-ghost btn-sm" (click)="agenda()">📅 Agenda</button>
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
  private auth = inject(AuthService);
  readonly escala = input.required<EscalaComCulto>();
  readonly mostrarSempre = input(false);
  /** pedido de troca aberto para esta escala, se houver */
  readonly troca = input<Troca | null>(null);
  readonly nomeSubstituto = input('');
  readonly mudou = output<void>();

  protected recusando = signal(false);
  protected trocando = signal(false);
  protected salvando = signal(false);
  protected erro = signal('');
  protected colegas = signal<Membro[]>([]);
  protected motivo = '';
  protected substituto = '';
  protected recado = '';

  protected STATUS_NOME = STATUS_NOME;
  protected hora = hora; protected dia = dia; protected semanaCurta = semanaCurta;
  protected semanaLonga = semanaLonga; protected diaMes = diaMes;

  ehHoje() {
    return isoDia(this.escala().culto.inicio) === hoje();
  }
  podeResponder() {
    return new Date(this.escala().culto.fim) > new Date();
  }
  nomeSub() {
    return this.nomeSubstituto() || 'um colega';
  }

  agenda() {
    adicionarAgenda(this.escala());
  }

  async abrirTroca() {
    this.erro.set('');
    try {
      const [equipes, membros] = await Promise.all([this.data.equipes(), this.data.membros()]);
      const dep = this.escala().departamento_id;
      const eu = this.auth.membro()?.id;
      const ids = new Set(equipes.filter((x) => x.departamento_id === dep).map((x) => x.membro_id));
      this.colegas.set(membros.filter((m) => m.ativo && m.id !== eu && ids.has(m.id)));
      this.substituto = '';
      this.recado = '';
      this.trocando.set(true);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  async pedirTroca() {
    await this.executar(async () => {
      await this.data.pedirTroca(this.escala().id, this.substituto || null, this.recado);
      this.trocando.set(false);
    });
  }

  async cancelarTroca(id: string) {
    await this.executar(() => this.data.cancelarTroca(id));
  }

  async responder(status: 'confirmado' | 'recusado') {
    await this.executar(async () => {
      const r = await this.data.responderEscala(this.escala().id, status, status === 'recusado' ? this.motivo || null : null);
      if (r === 'fila') this.erro.set('Sem internet: sua resposta será enviada quando a conexão voltar.');
      this.recusando.set(false);
    });
  }

  private async executar(f: () => Promise<unknown>, limparErro = true) {
    this.salvando.set(true);
    if (limparErro) this.erro.set('');
    try {
      await f();
      this.mudou.emit();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.salvando.set(false);
    }
  }
}
