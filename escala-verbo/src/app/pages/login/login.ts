import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { mensagemErro } from '../../core/supabase.service';
import { DataService } from '../../core/data.service';
import { CHAVE_CONVITE } from '../../core/models';
import { Logo } from '../../shared/logo';

type Modo = 'entrar' | 'criar' | 'esqueci';

@Component({
  selector: 'app-login',
  imports: [FormsModule, Logo],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login implements OnInit {
  private auth = inject(AuthService);
  private data = inject(DataService);
  /** ?convite=CODIGO */
  readonly convite = input<string>();
  protected codigoConvite = signal<string | null>(null);
  protected timeConvite = signal('');
  private router = inject(Router);

  protected modo = signal<Modo>('entrar');
  protected carregando = signal(false);
  protected erro = signal('');
  protected aviso = signal('');

  protected nome = '';
  protected email = '';
  protected senha = '';

  async ngOnInit() {
    let codigo = this.convite() ?? null;
    try { codigo ??= localStorage.getItem(CHAVE_CONVITE); } catch { /* ignora */ }
    if (!codigo) return;
    try {
      const info = await this.data.infoConvite(codigo);
      if (info?.valido) {
        this.codigoConvite.set(codigo);
        this.timeConvite.set(info.time_nome);
        try { localStorage.setItem(CHAVE_CONVITE, codigo); } catch { /* ignora */ }
        this.modo.set('criar');
      }
    } catch { /* sem convite */ }
  }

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
        const { data, error } = await this.auth.cadastrar(this.nome.trim(), this.email.trim(), this.senha, this.codigoConvite());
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
