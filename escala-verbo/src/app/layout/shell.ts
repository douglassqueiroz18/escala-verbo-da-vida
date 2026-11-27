import { Component, inject, OnInit, signal } from '@angular/core';
import { NotificacoesService } from '../core/notificacoes.service';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { nomeCargo } from '../core/models';
import { iniciais } from '../core/datas';
import { Guia } from './guia';
import { Logo } from '../shared/logo';
import { ConexaoService } from '../core/conexao.service';
import { DataService } from '../core/data.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Guia, Logo],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell implements OnInit {
  private push = inject(NotificacoesService);

  protected cx = inject(ConexaoService);
  protected menuAberto = signal(false);
  private data = inject(DataService);
  protected horaDados = (t: number) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  ngOnInit() {
    this.push.verificar();
    if (navigator.onLine) this.data.enviarFila(); // manda respostas guardadas sem internet
  }

  protected auth = inject(AuthService);
  private router = inject(Router);
  protected nomeCargo = nomeCargo;
  protected iniciais = iniciais;

  async sair() {
    await this.auth.sair();
    this.router.navigateByUrl('/login');
  }
}
