import { Component, inject, input, signal } from '@angular/core';
import { NotificacoesService } from '../core/notificacoes.service';

/** Card para ligar as notificações no celular. */
@Component({
  selector: 'app-ativar-notificacoes',
  template: `
    @switch (push.estado()) {
      @case ('desativado') {
        <div class="alert alert-info">
          <span class="icone">🔔</span>
          <span class="col gap-4 grow">
            <span class="strong">Receba aviso quando for escalado(a)</span>
            <span class="caption muted">Avisamos quando você for escalado(a), na véspera e 3 horas antes de servir.</span>
          </span>
          <button class="btn btn-primary btn-sm" (click)="ativar()" [disabled]="ativando()">
            {{ ativando() ? 'Ativando...' : 'Ativar notificações' }}
          </button>
        </div>
      }
      @case ('instalar-iphone') {
        <div class="alert alert-info">
          <span class="icone">🔔</span>
          <span class="col gap-4 grow">
            <span class="strong">No iPhone, instale o app para receber avisos</span>
            <span class="caption muted">No Safari, toque em Compartilhar ⬆️ › "Adicionar à Tela de Início". Depois abra pelo ícone e ative aqui.</span>
          </span>
        </div>
      }
      @case ('bloqueado') {
        @if (mostrarSempre()) {
          <div class="alert alert-danger">
            <span class="icone">🔕</span>
            <span class="col gap-4 grow">
              <span class="strong">Notificações bloqueadas neste aparelho</span>
              <span class="caption muted">Toque no cadeado ao lado do endereço do site (ou em Configurações › Notificações) e permita.</span>
            </span>
          </div>
        }
      }
      @case ('ativado') {
        @if (mostrarSempre()) {
          <div class="alert alert-ok">
            <span class="icone">✓</span>
            <span class="grow">Notificações ativadas neste aparelho.</span>
            <button class="link muted" (click)="push.desativar()">Desativar</button>
          </div>
        }
      }
    }
    @if (erro()) { <span class="caption c-danger">{{ erro() }}</span> }
  `,
  styles: `:host { display: contents; } .icone { background: transparent !important; font-size: 18px; }`,
})
export class AtivarNotificacoes {
  protected push = inject(NotificacoesService);
  /** true = mostra também os estados "ativado" e "bloqueado" */
  readonly mostrarSempre = input(false);
  protected ativando = signal(false);
  protected erro = signal('');

  async ativar() {
    this.ativando.set(true);
    this.erro.set((await this.push.ativar()) ?? '');
    this.ativando.set(false);
  }
}
