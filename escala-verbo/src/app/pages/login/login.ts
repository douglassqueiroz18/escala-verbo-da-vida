import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { mensagemErro } from '../../core/supabase.service';
import { Logo } from '../../shared/logo';

type Modo = 'entrar' | 'criar' | 'esqueci';

@Component({
  selector: 'app-login',
  imports: [FormsModule, Logo],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);

  protected modo = signal<Modo>('entrar');
  protected carregando = signal(false);
  protected erro = signal('');
  protected aviso = signal('');

  protected nome = '';
  protected email = '';
  protected senha = '';

  trocar(m: Modo) {
    this.modo.set(m);
    this.erro.set('');
    this.aviso.set('');
  }

  async enviar() {
    this.erro.set('');
    this.aviso.set('');
    this.carregando.set(true);
    try {
      if (this.modo() === 'entrar') {
        const { error } = await this.auth.entrar(this.email.trim(), this.senha);
        if (error) throw error;
        await this.auth.carregarMembro();
        this.router.navigateByUrl('/inicio');
      } else if (this.modo() === 'criar') {
        if (this.nome.trim().length < 3) throw new Error('Informe seu nome completo.');
        const { data, error } = await this.auth.cadastrar(this.nome.trim(), this.email.trim(), this.senha);
        if (error) throw error;
        if (data.session) {
          await this.auth.carregarMembro();
          this.router.navigateByUrl('/inicio');
        } else {
          this.aviso.set('Conta criada! Abra o e-mail que enviamos e clique no link para confirmar.');
          this.modo.set('entrar');
        }
      } else {
        const { error } = await this.auth.esqueciSenha(this.email.trim());
        if (error) throw error;
        this.aviso.set('Se o e-mail estiver cadastrado, você vai receber um link para criar uma nova senha.');
      }
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async google() {
    const { error } = await this.auth.entrarComGoogle();
    if (error) this.erro.set(mensagemErro(error));
  }
}
