import { Injectable, signal } from '@angular/core';

interface EventoInstalar extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Botão "Instalar app" (Android/Chrome/Edge). No iPhone a instalação é pelo menu Compartilhar. */
@Injectable({ providedIn: 'root' })
export class InstalarService {
  readonly disponivel = signal(false);
  private evento: EventoInstalar | null = null;

  readonly instalado = signal(
    window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true,
  );

  constructor() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); // guarda para mostrar no nosso botão
      this.evento = e as EventoInstalar;
      this.disponivel.set(true);
    });
    window.addEventListener('appinstalled', () => {
      this.disponivel.set(false);
      this.instalado.set(true);
    });
  }

  async instalar() {
    if (!this.evento) return;
    await this.evento.prompt();
    const { outcome } = await this.evento.userChoice;
    if (outcome === 'accepted') this.disponivel.set(false);
    this.evento = null;
  }
}
