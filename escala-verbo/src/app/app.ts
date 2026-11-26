import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { InstalarService } from './core/instalar.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: '<router-outlet />',
})
export class App {
  // criado logo no início para não perder o aviso "pode instalar" do navegador
  private instalar = inject(InstalarService);
}
