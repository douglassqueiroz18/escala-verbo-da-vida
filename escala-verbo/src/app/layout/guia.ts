import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { Cargo, nomeCargo } from '../core/models';

interface Passo {
  titulo: string;
  texto: string;
  rota?: string;
  botao?: string;
}

const VOLUNTARIO: Passo[] = [
  {
    titulo: 'Bem-vindo(a) à escala!',
    texto: 'Aqui você vê quando vai servir, confirma presença e acompanha os cultos e eventos da nossa casa. Leva 1 minuto para conhecer.',
  },
  {
    titulo: 'Coloque o app no celular e ative os avisos',
    texto: 'Android: no Chrome, toque em ⋮ › "Adicionar à tela inicial". iPhone: no Safari, toque em Compartilhar › "Adicionar à Tela de Início" e abra pelo ícone. Depois toque em "Ativar notificações" no Início: você recebe aviso quando for escalado(a), na véspera e 3 horas antes.',
  },
  {
    titulo: 'Entre na equipe do seu departamento',
    texto: 'Avise o coordenador do seu time (Música, Comunicação, Recepção, Infantil...) que você criou a conta. Ele te coloca na equipe e, a partir daí, você pode ser escalado(a).',
  },
  {
    titulo: 'Programação',
    texto: 'O calendário mostra todos os cultos e eventos do mês. Toque em um dia para ver os detalhes.',
    rota: '/programacao',
    botao: 'Ver programação',
  },
  {
    titulo: 'Confirme suas escalas',
    texto: 'Quando você for escalado(a), a escala aparece no Início e em "Minhas escalas". Toque em "Confirmar presença", ou em "Não posso ir" se não puder.',
    rota: '/minhas-escalas',
    botao: 'Ver minhas escalas',
  },
  {
    titulo: 'Não vai poder? Peça troca',
    texto: 'Em "Minhas escalas", toque em "🔄 Pedir troca" e escolha um colega do time (ou a equipe toda). Quem aceitar assume sua escala, e você e o coordenador são avisados.',
    rota: '/minhas-escalas',
    botao: 'Ver minhas escalas',
  },
  {
    titulo: 'Avise os dias em que não pode',
    texto: 'Vai viajar ou trabalhar? Em "Minhas escalas", adicione a data em "Dias que não posso servir". O coordenador vê isso antes de montar a escala.',
    rota: '/minhas-escalas',
    botao: 'Informar uma data',
  },
];

const COORDENADOR: Passo[] = [
  {
    titulo: 'Monte sua equipe',
    texto: 'Em "Minha equipe", adicione as pessoas do seu departamento e as funções (ex.: Vocal, Violão, Projeção). Só quem está na equipe aparece para ser escalado.',
    rota: '/equipe',
    botao: 'Abrir minha equipe',
  },
  {
    titulo: 'Monte a escala',
    texto: 'Em "Montar escala", escolha o culto, toque em "+ Adicionar voluntário", escolha a função e a pessoa. Quem já serve em outro departamento no mesmo horário aparece bloqueado.',
    rota: '/montar-escala',
    botao: 'Montar escala',
  },
  {
    titulo: 'Avise a equipe',
    texto: 'Depois de montar, toque em "Avisar equipe no WhatsApp": a mensagem com a escala fica pronta para mandar no grupo. Use "Copiar escala anterior" para ganhar tempo.',
  },
  {
    titulo: 'Monte o mês inteiro de uma vez',
    texto: 'Em "Montar o mês", escolha o mês e toque em "Sugerir automaticamente": o app preenche as vagas revezando a equipe, respeitando conflitos e indisponibilidades. Revise e salve.',
    rota: '/montar-mes',
    botao: 'Montar o mês',
  },
];

const ADMIN: Passo[] = [
  {
    titulo: 'Organize os departamentos',
    texto: 'Em "Departamentos", escolha o coordenador de cada um e quantas vagas ele precisa por culto. Ao escolher um voluntário como coordenador, o cargo dele já muda.',
    rota: '/departamentos',
    botao: 'Abrir departamentos',
  },
  {
    titulo: 'Defina os cargos',
    texto: 'Em "Pessoas e cargos", mude o cargo de cada pessoa e a quem ela responde. Toda conta nova entra como Voluntário.',
    rota: '/pessoas',
    botao: 'Abrir pessoas e cargos',
  },
  {
    titulo: 'Cultos e eventos',
    texto: 'Em "Eventos", use "Gerar cultos fixos" para criar as quintas 20h e os domingos 10h e 19h, e "+ Novo evento" para eventos especiais. Os coordenadores marcados recebem o pedido de escala.',
    rota: '/eventos',
    botao: 'Abrir eventos',
  },
];

const FIM: Passo = {
  titulo: 'Tudo pronto!',
  texto: 'Se precisar rever este guia, toque em "Como usar" no menu. Que Deus abençoe o seu serviço! 🙌',
};

@Component({
  selector: 'app-guia',
  template: `
    @if (aberto()) {
      <div class="fundo" (click)="fechar()">
        <div class="guia card" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div class="row between center">
            <span class="overline c-primary-2">Como usar · {{ nomeCargo(auth.cargo()) }}</span>
            <button class="link muted" (click)="fechar()">Pular</button>
          </div>

          <div class="pontos">
            @for (p of passos(); track $index) {
              <i [class.on]="$index <= i()"></i>
            }
          </div>

          @let p = atual();
          <span class="caption muted">Passo {{ i() + 1 }} de {{ passos().length }}</span>
          <h2 class="display-m">{{ p.titulo }}</h2>
          <p class="muted texto">{{ p.texto }}</p>

          @if (p.rota) {
            <button class="btn btn-secondary btn-sm ir" (click)="ir(p.rota)">{{ p.botao }} →</button>
          }

          <div class="row between center acoes">
            <button class="btn btn-ghost" (click)="i.set(i() - 1)" [disabled]="i() === 0">Voltar</button>
            @if (i() < passos().length - 1) {
              <button class="btn btn-primary" (click)="i.set(i() + 1)">Próximo</button>
            } @else {
              <button class="btn btn-primary" (click)="fechar()">Começar a usar</button>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .fundo { position: fixed; inset: 0; z-index: 50; background: rgba(0, 0, 0, .7); display: flex; align-items: center; justify-content: center; padding: 16px; }
    .guia { width: 100%; max-width: 520px; gap: 14px; box-shadow: 0 20px 60px rgba(0, 0, 0, .5); border-color: rgba(255, 107, 26, .4); }
    .pontos { display: flex; gap: 6px; }
    .pontos i { flex: 1; height: 4px; border-radius: 2px; background: var(--border); }
    .pontos i.on { background: var(--primary); }
    .texto { margin: 0; font-size: 15px; line-height: 22px; }
    .ir { align-self: flex-start; }
    .acoes { margin-top: 8px; }
  `,
})
export class Guia {
  protected auth = inject(AuthService);
  private router = inject(Router);
  protected nomeCargo = nomeCargo;

  protected aberto = signal(false);
  protected i = signal(0);

  protected passos = computed<Passo[]>(() => {
    const c = this.auth.cargo();
    const lista = [...VOLUNTARIO];
    if (this.auth.acessoCoordenacao()) lista.push(...COORDENADOR);
    if (this.auth.podeGerenciarDepartamentos()) lista.push(...ADMIN);
    // quem já cuida da equipe não precisa do passo "entre na equipe"
    const filtrada = c && c !== 'voluntario' ? lista.filter((p) => !p.titulo.startsWith('Entre na equipe')) : lista;
    return [...filtrada, FIM];
  });
  protected atual = computed(() => this.passos()[Math.min(this.i(), this.passos().length - 1)]!);

  constructor() {
    // Abre sozinho no primeiro acesso (e de novo quando a pessoa muda de cargo)
    effect(() => {
      const m = this.auth.membro();
      if (m && !this.jaViu(m.id, m.cargo)) {
        this.i.set(0);
        this.aberto.set(true);
      }
    });
  }

  abrir() {
    this.i.set(0);
    this.aberto.set(true);
  }

  fechar() {
    const m = this.auth.membro();
    if (m) this.marcar(m.id, m.cargo);
    this.aberto.set(false);
  }

  ir(rota: string) {
    this.router.navigateByUrl(rota);
    if (window.innerWidth < 720) this.fechar(); // no celular, mostra a tela inteira
  }

  private chave(id: string, cargo: Cargo) {
    return `guia-visto:${id}:${cargo}`;
  }
  private jaViu(id: string, cargo: Cargo): boolean {
    try { return localStorage.getItem(this.chave(id, cargo)) === '1'; } catch { return false; }
  }
  private marcar(id: string, cargo: Cargo) {
    try { localStorage.setItem(this.chave(id, cargo), '1'); } catch { /* navegador sem armazenamento */ }
  }
}
