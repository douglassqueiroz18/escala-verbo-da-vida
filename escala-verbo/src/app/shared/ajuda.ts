import { Component, computed, input, signal } from '@angular/core';

export type Tela =
  | 'inicio' | 'programacao' | 'minhas-escalas' | 'montar-escala'
  | 'equipe' | 'departamentos' | 'eventos' | 'evento-form' | 'pessoas' | 'indicadores'
  | 'perfil' | 'imprimir' | 'montar-mes';

interface Ajuda { titulo: string; resumo: string; passos: string[]; dica?: string }

const AJUDAS: Record<Tela, Ajuda> = {
  inicio: {
    titulo: 'Início',
    resumo: 'Seu resumo: a próxima vez que você serve e o que acontece na semana.',
    passos: [
      'O quadro laranja mostra sua próxima escala: dia, horário, time e função.',
      'Toque em "Confirmar presença" para avisar seu coordenador que você vai.',
      'Não pode ir? Toque em "Não posso ir" e informe o motivo em Minhas escalas.',
      'À direita (ou abaixo, no celular) ficam os cultos e eventos dos próximos dias.',
    ],
    dica: 'Toque em "Ativar notificações" para receber aviso no celular quando for escalado(a). Vai viajar? Use "Informar indisponibilidade".',
  },
  programacao: {
    titulo: 'Programação',
    resumo: 'O calendário do mês com todos os cultos e eventos.',
    passos: [
      'Use ‹ e › ao lado do mês para navegar.',
      'Filtre por "Cultos" ou "Eventos" no topo.',
      'Toque em um dia para ver os detalhes ao lado (ou abaixo, no celular).',
      'A barra de cada time mostra quantas vagas já foram preenchidas. Laranja-claro = falta gente.',
    ],
    dica: 'Coordenadores e gestores veem o botão "Abrir escala" em cada culto.',
  },
  'minhas-escalas': {
    titulo: 'Minhas escalas',
    resumo: 'Todas as vezes em que você foi escalado(a).',
    passos: [
      '"Próximas" mostra o que vem pela frente. "Histórico", o que já passou.',
      'Não vai poder? Toque em "🔄 Pedir troca": escolha um colega (ou a equipe toda). Quem aceitar assume a sua escala.',
      'Quando alguém te pedir troca, o pedido aparece no topo desta tela para você aceitar.',
      'Toque em "Confirmar presença" em cada escala pendente.',
      'Se não puder, toque em "Não posso ir", escreva o motivo e confirme. Seu coordenador verá.',
      'Em "Dias que não posso servir", escolha a data e toque em "Adicionar".',
    ],
    dica: 'Avise as indisponibilidades com antecedência: o coordenador vê antes de montar a escala.',
  },
  'montar-escala': {
    titulo: 'Montar escala',
    resumo: 'Onde o coordenador escolhe quem serve em cada culto.',
    passos: [
      'No topo, escolha o culto ou evento.',
      'No card do seu time, toque em "+ Adicionar voluntário".',
      'Ao lado, escolha a função e toque na pessoa. Ela entra na escala na hora.',
      'Para tirar alguém, toque no ✕ ao lado do nome.',
      'Toque em "Avisar equipe no WhatsApp" para mandar a escala pronta no grupo.',
      'Para o mês inteiro de uma vez, use "Montar o mês".',
    ],
    dica: 'Em vermelho = já serve em outro time no mesmo horário (bloqueado). Apagado = avisou que não pode nesse dia. "Copiar escala anterior" repete a do último culto igual.',
  },
  equipe: {
    titulo: 'Minha equipe',
    resumo: 'As pessoas e funções do time que você coordena.',
    passos: [
      'Em "Funções", adicione os papéis do time (ex.: Vocal, Câmera, Sala 4–7 anos).',
      'Em "Equipe", escolha uma pessoa na lista e toque em "Adicionar".',
      'Só quem está na equipe aparece para ser escalado em Montar escala.',
      'Toque em "📲 Convidar para o time": o WhatsApp abre com um link. Quem criar conta por ele já entra na sua equipe (vale 7 dias).',
    ],
    dica: 'A pessoa só aparece na lista depois de criar a conta no app. Mande o link para ela!',
  },
  departamentos: {
    titulo: 'Departamentos',
    resumo: 'Os times da igreja: quem coordena, quem lidera e quantas vagas por culto.',
    passos: [
      'Escolha o Coordenador(a) e o Líder de cada time. Salva sozinho.',
      'Em "Vagas/culto", defina quantas pessoas o time precisa em cada culto.',
      'Adicione funções e pessoas da equipe direto no card.',
      'Para criar um time novo, digite o nome no topo e toque em "+ Criar".',
    ],
    dica: 'Ao escolher um voluntário como coordenador ou líder, o cargo dele já muda.',
  },
  eventos: {
    titulo: 'Cultos e eventos',
    resumo: 'A lista de tudo que está programado para os próximos 90 dias.',
    passos: [
      '"Gerar cultos fixos" cria as quintas 20h e os domingos 10h e 19h dos próximos 60 dias (não duplica).',
      '"+ Novo evento" cadastra um culto especial, conferência, treinamento etc.',
      'Toque em "Editar" para mudar horário, times ou excluir.',
    ],
  },
  'evento-form': {
    titulo: 'Novo evento',
    resumo: 'Cadastro de um culto ou evento e dos times que vão servir.',
    passos: [
      'Escolha o tipo, dê um nome e preencha data, início e término.',
      'Marque os times que vão servir e ajuste as vagas de cada um.',
      'Defina um prazo para os coordenadores montarem a escala (opcional).',
      'Toque em "Salvar". O evento aparece na Programação para todos.',
    ],
    dica: 'Se o horário bater com outro culto, ninguém consegue ser escalado nos dois.',
  },
  perfil: {
    titulo: 'Meu perfil',
    resumo: 'Seus dados, seus times, avisos e agenda.',
    passos: [
      'Corrija seu nome e coloque seu WhatsApp para o coordenador falar com você.',
      'Veja em quais times você está.',
      'Ative as notificações neste aparelho.',
      'Toque em "Colocar minhas escalas na agenda" para baixar todas de uma vez.',
    ],
  },
  imprimir: {
    titulo: 'Escala do mês',
    resumo: 'A escala do mês inteiro, pronta para imprimir, salvar em PDF ou mandar no grupo.',
    passos: [
      'Escolha o mês e, se quiser, um time só.',
      'Toque em "Imprimir / salvar PDF". No celular, escolha "Salvar como PDF" na impressora.',
      '"Copiar para WhatsApp" copia a escala em texto, pronta para colar no grupo.',
    ],
  },
  'montar-mes': {
    titulo: 'Montar o mês',
    resumo: 'Monte a escala de todos os cultos do mês de uma vez, para um time.',
    passos: [
      'Escolha o mês e o seu time.',
      'Toque em "Sugerir automaticamente": o app preenche as vagas revezando a equipe.',
      'As sugestões aparecem tracejadas. Tire as que não quiser (✕) e toque em "Salvar sugestões".',
      'Também dá para adicionar pessoa por pessoa em cada culto.',
    ],
    dica: 'A sugestão respeita conflitos de horário e os dias que cada um avisou que não pode, e dá prioridade a quem serviu menos no mês.',
  },
  indicadores: {
    titulo: 'Indicadores',
    resumo: 'Como estão as escalas, as pessoas e os times, em números. Coordenadores veem só o próprio time.',
    passos: [
      'No topo, escolha "Este mês" ou "Últimos 3 meses" (vale para pessoas e recusas).',
      'Vagas preenchidas e confirmações olham sempre os próximos 30 dias.',
      'Toque num culto em "Escala incompleta" para abrir e completar a escala.',
      '"Carga alta" marca quem serviu o dobro da média: vale revezar.',
      '"Parados" são pessoas das equipes que não servem há mais de 30 dias: chame para servir.',
    ],
    dica: 'Passe o dedo (ou o mouse) sobre uma barra para ver os números exatos.',
  },
  pessoas: {
    titulo: 'Pessoas e cargos',
    resumo: 'Quem está no app, o cargo de cada um e a quem responde.',
    passos: [
      'Use a busca ou o filtro de cargo para achar alguém.',
      'Mude o cargo na coluna "Cargo". Salva sozinho.',
      'Em "Responde a", escolha o superior (ex.: coordenador responde a um líder).',
      'A tabela à direita mostra o que cada cargo pode fazer.',
    ],
    dica: 'Toda conta nova entra como Voluntário. Administrador, Pastor, Líder e Supervisor têm o mesmo acesso.',
  },
};

/** Link "? Como usar esta tela" que abre uma ajuda curta. */
@Component({
  selector: 'app-ajuda',
  template: `
    <button class="link gatilho" (click)="aberto.set(true)">? Como usar esta tela</button>
    @if (aberto()) {
      <div class="fundo" (click)="aberto.set(false)">
        <div class="card painel" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <div class="row between center">
            <span class="overline c-primary-2">Como usar</span>
            <button class="link muted" (click)="aberto.set(false)" aria-label="Fechar">✕</button>
          </div>
          <h2 class="display-m">{{ a().titulo }}</h2>
          <p class="muted">{{ a().resumo }}</p>
          <ol>
            @for (p of a().passos; track $index) { <li>{{ p }}</li> }
          </ol>
          @if (a().dica) { <div class="box caption"><span class="c-primary-2 strong">Dica: </span>{{ a().dica }}</div> }
          <button class="btn btn-primary" (click)="aberto.set(false)">Entendi</button>
        </div>
      </div>
    }
  `,
  styles: `
    .gatilho { align-self: flex-start; margin-top: 4px; }
    .fundo { position: fixed; inset: 0; z-index: 50; background: rgba(0, 0, 0, .7); display: flex; align-items: center; justify-content: center; padding: 16px; }
    .painel { width: 100%; max-width: 480px; max-height: 90vh; overflow-y: auto; gap: 12px; border-color: rgba(255, 107, 26, .4); text-transform: none; }
    p { margin: 0; }
    ol { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; line-height: 21px; }
    li::marker { color: var(--primary-2); font-weight: 700; }
  `,
})
export class AjudaTela {
  readonly tela = input.required<Tela>();
  protected aberto = signal(false);
  protected a = computed(() => AJUDAS[this.tela()]);
}
