export type Cargo = 'voluntario' | 'coordenador' | 'lider' | 'supervisor' | 'pastor' | 'secretaria' | 'administrador';
export type TipoCulto = 'culto' | 'evento' | 'reuniao';
export type StatusEscala = 'pendente' | 'confirmado' | 'recusado';

export interface Membro {
  id: string;
  nome: string;
  email: string;
  telefone: string | null;
  cargo: Cargo;
  superior_id: string | null;
  ativo: boolean;
  criado_em?: string;
}

export interface Departamento {
  id: string;
  nome: string;
  coordenador_id: string | null;
  lider_id: string | null;
  vagas_padrao: number;
}

export interface Funcao {
  id: string;
  departamento_id: string;
  nome: string;
}

export interface MembroDepartamento {
  membro_id: string;
  departamento_id: string;
}

export interface Culto {
  id: string;
  titulo: string;
  tipo: TipoCulto;
  inicio: string;
  fim: string;
  local: string | null;
  descricao: string | null;
  prazo_escala: string | null;
  criado_por: string | null;
}

export interface CultoDepartamento {
  culto_id: string;
  departamento_id: string;
  vagas: number;
}

export interface Escala {
  id: string;
  culto_id: string;
  departamento_id: string;
  membro_id: string;
  funcao: string;
  status: StatusEscala;
  motivo_recusa: string | null;
  criado_em?: string;
}

export interface EscalaComCulto extends Escala {
  culto: Culto;
  departamento: { nome: string };
}

export interface Indisponibilidade {
  id: string;
  membro_id: string;
  data: string;
  motivo: string | null;
}

export const CARGOS: { valor: Cargo; nome: string; descricao: string }[] = [
  { valor: 'voluntario', nome: 'Voluntário', descricao: 'Serve e confirma presença' },
  { valor: 'coordenador', nome: 'Coordenador', descricao: 'Monta a escala do seu departamento' },
  { valor: 'lider', nome: 'Líder', descricao: 'Acesso total · cuida dos departamentos' },
  { valor: 'supervisor', nome: 'Supervisor', descricao: 'Acesso total · acompanha os líderes' },
  { valor: 'pastor', nome: 'Pastor', descricao: 'Acesso total · visão geral' },
  { valor: 'secretaria', nome: 'Secretaria', descricao: 'Administrativo: eventos, departamentos e cargos' },
  { valor: 'administrador', nome: 'Administrador', descricao: 'Cuida do sistema · acesso total' },
];

export function nomeCargo(c: Cargo | undefined | null): string {
  return CARGOS.find((x) => x.valor === c)?.nome ?? '';
}

export const TIPOS: { valor: TipoCulto; nome: string }[] = [
  { valor: 'culto', nome: 'Culto' },
  { valor: 'evento', nome: 'Evento especial' },
  { valor: 'reuniao', nome: 'Reunião / treinamento' },
];

export const STATUS_NOME: Record<StatusEscala, string> = {
  pendente: 'Pendente',
  confirmado: 'Confirmado',
  recusado: 'Não pode',
};

export interface Troca {
  id: string;
  escala_id: string;
  solicitante_id: string;
  substituto_id: string | null;
  mensagem: string | null;
  status: 'aberta' | 'aceita' | 'recusada' | 'cancelada';
  criado_em: string;
}

export interface TrocaCompleta extends Troca {
  escala: Escala & { culto: Culto; departamento: { nome: string } };
  solicitante: { nome: string };
}

export interface Convite {
  id: string;
  codigo: string;
  departamento_id: string;
  expira_em: string;
  usos: number;
  ativo: boolean;
}

/** Guarda o convite enquanto a pessoa cria a conta / entra. */
export const CHAVE_CONVITE = 'convite-pendente';
