import { EscalaComCulto } from './models';

/** Adicionar escalas à agenda do celular (Google Agenda ou calendário do iPhone). */

const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');

function titulo(e: EscalaComCulto) {
  return `Servir: ${e.departamento.nome} · ${e.funcao}`;
}

export function ehIphone() {
  return /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
}

export function linkGoogleAgenda(e: EscalaComCulto): string {
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: titulo(e),
    dates: `${utc(e.culto.inicio)}/${utc(e.culto.fim)}`,
    details: `${e.culto.titulo}\nEscala Verbo da Vida Três Lagoas`,
    location: e.culto.local ?? 'Verbo da Vida Três Lagoas',
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

export function arquivoIcs(lista: EscalaComCulto[]): string {
  const agora = utc(new Date().toISOString());
  const eventos = lista.map((e) => [
    'BEGIN:VEVENT',
    `UID:${e.id}@escala-verbo-da-vida`,
    `DTSTAMP:${agora}`,
    `DTSTART:${utc(e.culto.inicio)}`,
    `DTEND:${utc(e.culto.fim)}`,
    `SUMMARY:${esc(titulo(e))}`,
    `DESCRIPTION:${esc(e.culto.titulo + ' · Escala Verbo da Vida Três Lagoas')}`,
    `LOCATION:${esc(e.culto.local ?? 'Verbo da Vida Três Lagoas')}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Você serve hoje', 'TRIGGER:-PT3H', 'END:VALARM',
    'END:VEVENT',
  ].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Verbo da Vida Tres Lagoas//Escala//PT', 'CALSCALE:GREGORIAN', ...eventos, 'END:VCALENDAR'].join('\r\n');
}

export function baixarIcs(lista: EscalaComCulto[], nome = 'escala-verbo.ics') {
  const blob = new Blob([arquivoIcs(lista)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** iPhone: arquivo .ics (abre no Calendário). Demais: Google Agenda. */
export function adicionarAgenda(e: EscalaComCulto) {
  if (ehIphone()) baixarIcs([e], 'escala.ics');
  else window.open(linkGoogleAgenda(e), '_blank');
}
