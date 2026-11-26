import { inject, Injectable, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { environment } from '../../environments/environment';

export type EstadoPush =
  | 'carregando'
  | 'nao-suportado'     // navegador sem suporte
  | 'instalar-iphone'   // iPhone: precisa adicionar à tela de início
  | 'bloqueado'         // a pessoa negou a permissão
  | 'desativado'        // pode ativar
  | 'ativado';

/** Notificações no celular (Web Push). */
@Injectable({ providedIn: 'root' })
export class NotificacoesService {
  private sb = inject(SupabaseService).client;
  readonly estado = signal<EstadoPush>('carregando');
  private registro: ServiceWorkerRegistration | null = null;

  private get ehIphone() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent);
  }
  private get instalado() {
    return window.matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  }

  async verificar() {
    try {
      const suporta = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
      if (!suporta) {
        this.estado.set(this.ehIphone && !this.instalado ? 'instalar-iphone' : 'nao-suportado');
        return;
      }
      this.registro = await navigator.serviceWorker.register('/sw.js');
      if (Notification.permission === 'denied') { this.estado.set('bloqueado'); return; }
      const inscricao = await this.registro.pushManager.getSubscription();
      if (inscricao && Notification.permission === 'granted') {
        await this.salvar(inscricao); // garante que está ligada à pessoa logada
        this.estado.set('ativado');
      } else {
        this.estado.set('desativado');
      }
    } catch (e) {
      console.warn('notificações indisponíveis', e);
      this.estado.set('nao-suportado');
    }
  }

  async ativar(): Promise<string | null> {
    try {
      const permissao = await Notification.requestPermission();
      if (permissao !== 'granted') {
        this.estado.set(permissao === 'denied' ? 'bloqueado' : 'desativado');
        return permissao === 'denied' ? 'Você bloqueou as notificações. Libere nas configurações do navegador.' : null;
      }
      const resp = await fetch(`${environment.supabaseUrl}/functions/v1/notificar`, {
        headers: { apikey: environment.supabaseKey },
      });
      const { vapidPublicKey } = await resp.json();
      if (!vapidPublicKey) return 'As notificações ainda não foram configuradas no servidor. Avise o administrador.';
      const reg = this.registro ?? (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;
      const inscricao = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64ParaBytes(vapidPublicKey),
      });
      await this.salvar(inscricao);
      this.estado.set('ativado');
      return null;
    } catch (e) {
      console.error(e);
      return 'Não foi possível ativar as notificações neste aparelho.';
    }
  }

  async desativar() {
    const reg = this.registro ?? (await navigator.serviceWorker.getRegistration());
    const inscricao = await reg?.pushManager.getSubscription();
    if (inscricao) {
      await this.sb.from('push_inscricoes').delete().eq('endpoint', inscricao.endpoint);
      await inscricao.unsubscribe();
    }
    this.estado.set('desativado');
  }

  private async salvar(inscricao: PushSubscription) {
    const j = inscricao.toJSON();
    const { error } = await this.sb.rpc('registrar_push', {
      p_endpoint: inscricao.endpoint,
      p_p256dh: j.keys?.['p256dh'] ?? '',
      p_auth: j.keys?.['auth'] ?? '',
    });
    if (error) throw error;
  }
}

function base64ParaBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
