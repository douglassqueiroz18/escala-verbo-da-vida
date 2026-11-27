import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../core/auth.service';
import { DataService } from '../../core/data.service';
import { Culto, Departamento, Escala, Membro } from '../../core/models';
import { diaMes, hora, hoje, inicioDoDia, semanaCurta } from '../../core/datas';
import { mensagemErro } from '../../core/supabase.service';
import { AjudaTela } from '../../shared/ajuda';
import { Logo } from '../../shared/logo';

/** Escala do mês para imprimir, salvar em PDF ou mandar no WhatsApp. */
@Component({
  selector: 'app-imprimir',
  imports: [FormsModule, AjudaTela, Logo],
  template: `
    <div class="page">
      <header class="page-header nao-imprimir">
        <div class="col gap-4">
          <span class="overline">Programação</span>
          <h1 class="display-l">Escala do mês</h1>
          <app-ajuda tela="imprimir" />
        </div>
        <div class="acoes">
          <select class="input" [ngModel]="mes()" (ngModelChange)="mes.set($event); carregar()">
            @for (m of meses; track m.valor) { <option [value]="m.valor">{{ m.nome }}</option> }
          </select>
          <select class="input" [ngModel]="time()" (ngModelChange)="time.set($event)">
            <option value="">Todos os times</option>
            @for (d of deps(); track d.id) { <option [value]="d.id">{{ d.nome }}</option> }
          </select>
        </div>
      </header>

      <div class="row gap-8 wrap nao-imprimir">
        <button class="btn btn-primary" (click)="imprimir()">🖨️ Imprimir / salvar PDF</button>
        <button class="btn btn-secondary" (click)="copiar()">Copiar para WhatsApp</button>
        @if (msg()) { <span class="caption c-success center-v">{{ msg() }}</span> }
      </div>
      @if (erro()) { <div class="alert alert-danger nao-imprimir"><span class="icone">!</span>{{ erro() }}</div> }

      <section class="folha">
        <div class="cabecalho">
          <app-logo [tamanho]="48" />
          <div class="col gap-4">
            <span class="titulo-folha">Escala · {{ nomeMes() }}</span>
            <span class="sub">Verbo da Vida Três Lagoas{{ time() ? ' · ' + nomeTime() : '' }}</span>
          </div>
        </div>

        @for (c of linhas(); track c.culto.id) {
          <div class="culto">
            <div class="quando">
              <span class="dia">{{ semanaCurta(c.culto.inicio) }} {{ diaMes(c.culto.inicio) }}</span>
              <span class="hora">{{ hora(c.culto.inicio) }} · {{ c.culto.titulo }}</span>
            </div>
            <div class="times">
              @for (t of c.times; track t.nome) {
                <div class="time">
                  <span class="nome-time">{{ t.nome }}</span>
                  <span class="pessoas">{{ t.pessoas.length ? t.pessoas.join(' · ') : '—' }}</span>
                </div>
              }
            </div>
          </div>
        } @empty {
          <div class="vazio">Nenhuma escala neste mês{{ time() ? ' para este time' : '' }}.</div>
        }
        <span class="rodape">Confirme sua presença no app: escala-verbo-da-vida.vercel.app</span>
      </section>
    </div>
  `,
  styles: `
    .acoes select { width: auto; min-width: 170px; }
    .center-v { align-self: center; }
    .folha { background: #fff; color: #111; border-radius: 12px; padding: 28px; display: flex; flex-direction: column; gap: 14px; }
    .cabecalho { display: flex; gap: 14px; align-items: center; border-bottom: 3px solid #ff6b1a; padding-bottom: 14px; }
    .titulo-folha { font-family: var(--display); font-size: 30px; line-height: 34px; text-transform: uppercase; }
    .sub { font-size: 13px; color: #555; }
    .culto { display: grid; grid-template-columns: 170px 1fr; gap: 14px; padding: 10px 0; border-bottom: 1px solid #e5e5e5; break-inside: avoid; }
    .quando { display: flex; flex-direction: column; }
    .dia { font-family: var(--display); font-size: 20px; line-height: 24px; text-transform: uppercase; }
    .hora { font-size: 12px; color: #555; }
    .times { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 6px 16px; }
    .time { display: flex; flex-direction: column; font-size: 13px; }
    .nome-time { font-weight: 700; color: #c2410c; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
    .pessoas { color: #222; }
    .vazio { color: #555; border-color: #ddd; }
    .rodape { font-size: 11px; color: #777; text-align: center; margin-top: 6px; }
    @media (max-width: 720px) { .culto { grid-template-columns: 1fr; gap: 6px; } .folha { padding: 18px; } }
    @media print { .folha { padding: 0; border-radius: 0; } .culto { grid-template-columns: 150px 1fr; } }
  `,
})
export class Imprimir implements OnInit {
  private data = inject(DataService);
  private auth = inject(AuthService);

  protected meses = Array.from({ length: 4 }, (_, i) => {
    const [a, m] = hoje().split('-').map(Number);
    const d = new Date(Date.UTC(a!, m! - 2 + i, 15));
    return { valor: d.toISOString().slice(0, 7), nome: new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d) };
  });
  protected mes = signal(hoje().slice(0, 7));
  protected time = signal('');
  protected cultos = signal<Culto[]>([]);
  protected escalas = signal<Escala[]>([]);
  protected deps = signal<Departamento[]>([]);
  protected membros = signal<Membro[]>([]);
  protected erro = signal('');
  protected msg = signal('');
  protected hora = hora; protected diaMes = diaMes; protected semanaCurta = semanaCurta;

  protected nomeMes = computed(() => this.meses.find((m) => m.valor === this.mes())?.nome ?? this.mes());
  protected nomeTime = computed(() => this.deps().find((d) => d.id === this.time())?.nome ?? '');

  protected linhas = computed(() => {
    const nome = new Map(this.membros().map((m) => [m.id, m.nome]));
    return this.cultos()
      .map((c) => {
        const esc = this.escalas().filter((e) => e.culto_id === c.id && e.status !== 'recusado' && (!this.time() || e.departamento_id === this.time()));
        const times = this.deps()
          .filter((d) => esc.some((e) => e.departamento_id === d.id))
          .map((d) => ({
            nome: d.nome,
            pessoas: esc.filter((e) => e.departamento_id === d.id)
              .map((e) => `${(nome.get(e.membro_id) ?? '?').split(' ').slice(0, 2).join(' ')} (${e.funcao})`),
          }));
        return { culto: c, times };
      })
      .filter((x) => x.times.length);
  });

  async ngOnInit() {
    await this.carregar();
    // coordenador: já abre no time dele
    const eu = this.auth.membro()?.id;
    const meu = this.deps().find((d) => d.coordenador_id === eu);
    if (meu && !this.auth.acessoGestao()) this.time.set(meu.id);
  }

  async carregar() {
    this.erro.set('');
    try {
      const [a, m] = this.mes().split('-').map(Number);
      const prox = new Date(Date.UTC(a!, m!, 1)).toISOString().slice(0, 10);
      const [cultos, deps, membros] = await Promise.all([
        this.data.cultosEntre(inicioDoDia(`${this.mes()}-01`), inicioDoDia(prox)),
        this.data.departamentos(), this.data.membros(),
      ]);
      const escalas = await this.data.escalasDosCultos(cultos.map((c) => c.id));
      this.cultos.set(cultos); this.deps.set(deps); this.membros.set(membros); this.escalas.set(escalas);
    } catch (e) {
      this.erro.set(mensagemErro(e));
    }
  }

  imprimir() {
    window.print();
  }

  async copiar() {
    const texto = [`📅 *Escala · ${this.nomeMes()}*${this.time() ? ' · ' + this.nomeTime() : ''}`, '']
      .concat(this.linhas().map((l) =>
        `*${semanaCurta(l.culto.inicio)} ${diaMes(l.culto.inicio)} · ${hora(l.culto.inicio)}* — ${l.culto.titulo}\n` +
        l.times.map((t) => `  ${t.nome}: ${t.pessoas.join(', ')}`).join('\n')))
      .concat(['', `Confirme no app: ${location.origin}/minhas-escalas`]).join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      this.msg.set('Copiado! Cole no grupo do WhatsApp.');
    } catch {
      window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank');
    }
  }
}
