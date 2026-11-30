import { Component, inject, input, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { CHAVE_CONVITE } from '../../core/models';
import { mensagemErro } from '../../core/supabase.service';
import { Logo } from '../../shared/logo';

/** Abre pelo link /convite/CODIGO enviado no WhatsApp. */
@Component({
  selector: 'app-convite',
  imports: [RouterLink, Logo],
  template: `
    <div class="centro">
      <div class="card caixa">
        <app-logo [tamanho]="64" />
        @if (carregando()) {
          <p class="muted">Abrindo convite...</p>
        } @else if (time() && valido()) {
          <span class="overline c-primary-2">Convite</span>
          <h1 class="display-l">Bem-vindo(a) à equipe de {{ time() }}!</h1>
          <p class="muted">Crie sua conta (ou entre, se já tiver) e você já entra no time.</p>
          <a class="btn btn-primary btn-block" routerLink="/login" [queryParams]="{ convite: codigo() }">Continuar</a>
        } @else {
          <h1 class="display-m">Convite inválido ou vencido</h1>
          <p class="muted">{{ erro() || 'Peça um link novo ao coordenador do seu time.' }}</p>
          <a class="btn btn-secondary btn-block" routerLink="/login">Ir para o login</a>
        }
      </div>
    </div>
  `,
  styles: `
    .centro { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px;
      background: radial-gradient(60% 55% at 50% 10%, rgba(255, 107, 26, .35), rgba(11, 11, 13, 0) 100%), var(--bg); }
    .caixa { width: 100%; max-width: 440px; align-items: center; text-align: center; gap: 14px; padding: 32px 24px; }
    p { margin: 0; }
  `,
})
export class ConviteEntrada implements OnInit {
  private data = inject(DataService);
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly codigo = input.required<string>();
  protected carregando = signal(true);
  protected time = signal('');
  protected valido = signal(false);
  protected erro = signal('');

  async ngOnInit() {
    try {
      const info = await this.data.infoConvite(this.codigo());
      this.time.set(info?.time_nome ?? '');
      this.valido.set(!!info?.valido);
      if (info?.valido) {
        try { localStorage.setItem(CHAVE_CONVITE, this.codigo()); } catch { /* ignora */ }
        // já está logado? entra no time na hora
        await this.auth.aguardar();
        if (this.auth.sessao()) {
          this.router.navigateByUrl('/inicio');
          return;
        }
      }
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.carregando.set(false);
    }
  }
}
