import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Culto, Membro, TIPOS } from '../../core/models';
import { diaMes, hora, hoje, inicioDoDia, semanaCurta, somarDias, dia } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';

import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-eventos',
  imports: [RouterLink, AjudaTela],
  template: `
    <div class="page">
      <header class="page-header">
        <div class="col gap-4">
          <span class="overline">Gestão</span>
          <h1 class="display-l">Cultos e eventos</h1>
      <app-ajuda tela="eventos" />
        </div>
        @if (auth.podeCadastrarEvento()) {
          <div class="acoes">
            <button class="btn btn-secondary" (click)="gerar()" [disabled]="gerando()">Gerar cultos fixos (60 dias)</button>
            <a class="btn btn-primary" routerLink="/eventos/novo">+ Novo evento</a>
          </div>
        }
      </header>

      @if (!auth.podeCadastrarEvento()) {
        <div class="alert alert-info"><span class="icone">i</span>Só Administrador, Pastor, Líder, Supervisor e Secretaria cadastram cultos e eventos. Você pode acompanhar a lista.</div>
      }
      @if (msg()) { <div class="alert alert-ok"><span class="icone">✓</span>{{ msg() }}</div> }
      @if (erro()) { <div class="alert alert-danger"><span class="icone">!</span>{{ erro() }}</div> }

      <section class="card">
        @for (c of cultos(); track c.id) {
          <div class="list-row">
            <div class="date-blk"><span class="overline">{{ semanaCurta(c.inicio) }}</span><span class="num">{{ dia(c.inicio) }}</span></div>
            <div class="col gap-4 grow">
              <span class="strong">{{ c.titulo }}</span>
              <span class="caption muted">{{ diaMes(c.inicio) }} · {{ hora(c.inicio) }} às {{ hora(c.fim) }}
                @if (c.criado_por) { · cadastrado por {{ nome(c.criado_por) }} }</span>
            </div>
            <span class="badge b-{{ c.tipo }}">{{ tipoNome(c.tipo) }}</span>
            @if (auth.podeCadastrarEvento()) {
              <a class="btn btn-ghost btn-sm" [routerLink]="['/eventos', c.id]">Editar</a>
            }
          </div>
          <div class="divider"></div>
        } @empty {
          <div class="vazio">Nenhum culto ou evento nos próximos 90 dias.</div>
        }
      </section>
    </div>
  `,
})
export class Eventos implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);
  protected cultos = signal<Culto[]>([]);
  protected membros = signal<Membro[]>([]);
  protected gerando = signal(false);
  protected msg = signal('');
  protected erro = signal('');
  protected hora = hora; protected diaMes = diaMes; protected semanaCurta = semanaCurta; protected dia = dia;
  protected tipoNome = (t: string) => TIPOS.find((x) => x.valor === t)?.nome ?? t;

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      const h = hoje();
      const [c, m] = await Promise.all([
        this.data.cultosEntre(inicioDoDia(h), inicioDoDia(somarDias(h, 90))),
        this.data.membros(),
      ]);
      this.cultos.set(c);
      this.membros.set(m);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  nome(id: string) {
    return this.membros().find((m) => m.id === id)?.nome ?? '';
  }

  async gerar() {
    this.gerando.set(true);
    this.msg.set('');
    try {
      const h = hoje();
      const n = await this.data.gerarCultosPadrao(h, somarDias(h, 60));
      this.msg.set(n ? `${n} culto(s) criado(s): quintas 20h e domingos 10h e 19h.` : 'Os cultos fixos dos próximos 60 dias já existiam.');
      await this.carregar();
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.gerando.set(false);
    }
  }
}
