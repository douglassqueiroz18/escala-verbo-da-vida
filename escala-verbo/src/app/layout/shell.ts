import { Component, inject, OnInit } from '@angular/core';
import { NotificacoesService } from '../core/notificacoes.service';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { nomeCargo } from '../core/models';
import { iniciais } from '../core/datas';
import { Guia } from './guia';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Guia],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell implements OnInit {
  private push = inject(NotificacoesService);

  ngOnInit() {
    this.push.verificar();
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
