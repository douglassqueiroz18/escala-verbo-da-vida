import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { mensagemErro } from '../../core/supabase.service';

/** Aberta pelo link "Esqueci minha senha" enviado por e-mail. */
@Component({
  selector: 'app-nova-senha',
  imports: [FormsModule],
  template: `
    <div class="centro">
      <form class="card" (ngSubmit)="salvar()">
        <h1 class="display-l">Nova senha</h1>
        @if (erro()) { <div class="alert alert-danger"><span class="icone">!</span>{{ erro() }}</div> }
        <label class="field"><span>Nova senha (mínimo 6 caracteres)</span>
          <input name="senha" type="password" [(ngModel)]="senha" minlength="6" autocomplete="new-password" required />
        </label>
        <button class="btn btn-primary" [disabled]="salvando()">Salvar e entrar</button>
      </form>
    </div>
  `,
  styles: `.centro { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; }
           .card { width: 100%; max-width: 420px; gap: 18px; }`,
})
export class NovaSenha {
  private auth = inject(AuthService);
  private router = inject(Router);
  protected senha = '';
  protected erro = signal('');
  protected salvando = signal(false);

  async salvar() {
    this.salvando.set(true);
    const { error } = await this.auth.definirSenha(this.senha);
    this.salvando.set(false);
    if (error) this.erro.set(mensagemErro(error));
    else this.router.navigateByUrl('/inicio');
  }
}
