import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { nomeCargo } from '../core/models';
import { iniciais } from '../core/datas';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected auth = inject(AuthService);
  private router = inject(Router);
  protected nomeCargo = nomeCargo;
  protected iniciais = iniciais;

  async sair() {
    await this.auth.sair();
    this.router.navigateByUrl('/login');
  }
}
