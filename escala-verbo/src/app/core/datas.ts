// Três Lagoas (MS) usa o fuso de Campo Grande (UTC-4, sem horário de verão).
export const FUSO = 'America/Campo_Grande';
export const OFFSET = '-04:00';

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, ...o });
const fHora = fmt({ hour: '2-digit', minute: '2-digit' });
const fDia = fmt({ day: '2-digit' });
const fDiaMes = fmt({ day: '2-digit', month: '2-digit' });
const fSemanaCurta = fmt({ weekday: 'short' });
const fSemanaLonga = fmt({ weekday: 'long' });
const fLonga = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const fIso = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' });
const fHoraIso = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hour12: false });

/** "20h" ou "19h30" */
export function hora(iso: string): string {
  const [h, m] = fHora.format(new Date(iso)).split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}
export const dia = (iso: string) => fDia.format(new Date(iso));
export const diaMes = (iso: string) => fDiaMes.format(new Date(iso));
export const semanaCurta = (iso: string) => fSemanaCurta.format(new Date(iso)).replace('.', '').toUpperCase().slice(0, 3);
export const semanaLonga = (iso: string) => fSemanaLonga.format(new Date(iso));
export const dataLonga = (iso: string | Date) => fLonga.format(new Date(iso));
/** "2026-12-24" no fuso da igreja */
export const isoDia = (d: string | Date) => fIso.format(new Date(d));
/** "20:00" no fuso da igreja */
export const isoHora = (d: string | Date) => fHoraIso.format(new Date(d));
/** Junta "2026-12-24" + "20:00" em um instante com fuso */
export const juntar = (data: string, horaStr: string) => new Date(`${data}T${horaStr}:00${OFFSET}`).toISOString();

export function inicioDoDia(data: string): string {
  return juntar(data, '00:00');
}
export function somarDias(data: string, n: number): string {
  const d = new Date(`${data}T12:00:00${OFFSET}`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoDia(d);
}
export const hoje = () => isoDia(new Date());

export function iniciais(nome: string | undefined | null): string {
  if (!nome) return '?';
  return nome
    .split(' ')
    .filter((p) => p && !p.endsWith('.'))
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}
