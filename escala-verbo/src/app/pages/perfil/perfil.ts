import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { nomeCargo } from '../../core/models';
import { iniciais, hoje, inicioDoDia } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { baixarIcs } from '../../core/agenda';
import { AtivarNotificacoes } from '../../shared/ativar-notificacoes';
import { AjudaTela } from '../../shared/ajuda';

@Component({
  selector: 'app-perfil',
  imports: [FormsModule, AtivarNotificacoes, AjudaTela],
  template: `
    <div class="page">
      <header class="page-header">
        <div class="col gap-4">
          <span class="overline">Sua conta</span>
          <h1 class="display-l">Meu perfil</h1>
          <app-ajuda tela="perfil" />
        </div>
      </header>

      <div class="row stack-md">
        <section class="card grow">
          <div class="row gap-16 center">
            <span class="avatar grande">{{ iniciais(nome || auth.membro()?.nome) }}</span>
            <span class="col gap-4">
              <span class="title">{{ auth.membro()?.nome }}</span>
              <span class="caption muted">{{ nomeCargo(auth.cargo()) }} · {{ auth.membro()?.email }}</span>
            </span>
          </div>
          <form class="col gap-16" (ngSubmit)="salvar()">
            <label class="field"><span>Nome completo</span><input name="nome" [(ngModel)]="nome" required /></label>
            <label class="field"><span>Telefone / WhatsApp</span>
              <input name="tel" type="tel" [(ngModel)]="telefone" placeholder="(67) 99999-9999" />
            </label>
            <label class="field"><span>E-mail (não pode ser alterado)</span><input [value]="auth.membro()?.email ?? ''" disabled /></label>
            @if (msg()) { <div class="alert alert-ok"><span class="icone">✓</span>{{ msg() }}</div> }
            @if (erro()) { <div class="alert alert-danger"><span class="icone">!</span>{{ erro() }}</div> }
            <button class="btn btn-primary" [disabled]="salvando() || nome.trim().length < 3">Salvar</button>
          </form>
        </section>

        <section class="card side">
          <h3 class="title">Meus times</h3>
          @for (t of times(); track t) { <span class="chip">{{ t }}</span> } @empty {
            <span class="caption muted">Você ainda não está em nenhuma equipe. Avise o coordenador do seu time.</span>
          }
          <div class="divider"></div>
          <h3 class="title">Avisos e agenda</h3>
          <app-ativar-notificacoes [mostrarSempre]="true" />
          <button class="btn btn-secondary" (click)="agenda()">📅 Colocar minhas escalas na agenda</button>
          <div class="divider"></div>
          <button class="btn btn-danger" (click)="sair()">Sair da conta</button>
        </section>
      </div>
    </div>
  `,
  styles: `.grande { width: 56px; height: 56px; font-size: 18px; } .chip { align-self: flex-start; }`,
})
export class Perfil implements OnInit {
  protected auth = inject(AuthService);
  private data = inject(DataService);
  private router = inject(Router);
  protected nomeCargo = nomeCargo;
  protected iniciais = iniciais;
  protected nome = '';
  protected telefone = '';
  protected times = signal<string[]>([]);
  protected salvando = signal(false);
  protected msg = signal('');
  protected erro = signal('');

  async ngOnInit() {
    if (!this.auth.membro()) await this.auth.carregarMembro();
    const m = this.auth.membro();
    this.nome = m?.nome ?? '';
    this.telefone = m?.telefone ?? '';
    try {
      const [eq, deps] = await Promise.all([this.data.equipes(), this.data.departamentos()]);
      const meus = new Set(eq.filter((x) => x.membro_id === m?.id).map((x) => x.departamento_id));
      deps.filter((d) => d.coordenador_id === m?.id).forEach((d) => meus.add(d.id));
      this.times.set(deps.filter((d) => meus.has(d.id)).map((d) => d.nome + (d.coordenador_id === m?.id ? ' (coordenador)' : '')));
    } catch { /* sem internet */ }
  }

  async salvar() {
    const id = this.auth.membro()?.id;
    if (!id) return;
    this.salvando.set(true); this.msg.set(''); this.erro.set('');
    try {
      await this.data.atualizarMembro(id, { nome: this.nome.trim(), telefone: this.telefone.trim() || null });
      await this.auth.carregarMembro();
      this.msg.set('Dados salvos.');
    } catch (e) {
      this.erro.set(mensagemErro(e));
    } finally {
      this.salvando.set(false);
    }
  }

  async agenda() {
    const id = this.auth.membro()?.id;
    if (!id) return;
    const agora = inicioDoDia(hoje());
    const lista = (await this.data.minhasEscalas(id)).filter((e) => e.culto.inicio >= agora && e.status !== 'recusado');
    if (!lista.length) { this.msg.set('Você não tem escalas futuras para colocar na agenda.'); return; }
    baixarIcs(lista);
  }

  async sair() {
    await this.auth.sair();
    this.router.navigateByUrl('/login');
  }
}
