import { Component, input, signal } from '@angular/core';

/** Logo da igreja. Para trocar, mude só este endereço. */
export const LOGO_URL =
  'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRuO7NoDGuH5qbeb8K7PIWR6Ti2QG3SR2gcvrEG-8_HRQ&s=10';

/** Mostra a logo; se a imagem não carregar (link fora do ar ou sem internet), mostra o "VV". */
@Component({
  selector: 'app-logo',
  template: `
    @if (!falhou()) {
      <img [src]="url" alt="Verbo da Vida" [style.width.px]="tamanho()" [style.height.px]="tamanho()"
           referrerpolicy="no-referrer" (error)="falhou.set(true)" />
    } @else {
      <span class="vv" [style.width.px]="tamanho()" [style.height.px]="tamanho()"
            [style.font-size.px]="tamanho() * 0.42">VV</span>
    }
  `,
  styles: `
    :host { display: inline-flex; flex-shrink: 0; }
    img { border-radius: 50%; object-fit: cover; background: #fff; }
    .vv {
      border-radius: 50%; display: inline-flex; align-items: center; justify-content: center;
      background: linear-gradient(90deg, #7a2e0e, #ff6b1a); font-family: var(--display); color: #fff;
    }
  `,
})
export class Logo {
  readonly tamanho = input(44);
  protected url = LOGO_URL;
  protected falhou = signal(false);
}
