// Função que envia as notificações no celular (Web Push).
// Chamada pelo banco: ao escalar, ao recusar e a cada 15 min (lembretes).
// Publicar: npx supabase functions deploy notificar --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const FUSO = 'America/Campo_Grande';
const SITE = Deno.env.get('SITE_URL') ?? 'https://escala-verbo-da-vida.vercel.app';

function chaveSecreta(): string {
  const novas = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (novas) {
    try { return JSON.parse(novas)['default']; } catch { /* usa a antiga */ }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

const sb = createClient(Deno.env.get('SUPABASE_URL')!, chaveSecreta(), { auth: { persistSession: false } });

let vapidPronto = false;
function prepararVapid() {
  if (vapidPronto) return;
  webpush.setVapidDetails(
    Deno.env.get('VAPID_SUBJECT') ?? 'mailto:contato@example.com',
    Deno.env.get('VAPID_PUBLIC_KEY')!,
    Deno.env.get('VAPID_PRIVATE_KEY')!,
  );
  vapidPronto = true;
}

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, ...o });
function hora(iso: string) {
  const [h, m] = fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(iso)).split(':');
  return m === '00' ? `${Number(h)}h` : `${Number(h)}h${m}`;
}
const quando = (iso: string) => {
  const s = fmt({ weekday: 'long', day: '2-digit', month: '2-digit' }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const diaIso = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(d);
const horaLocal = (d: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', hour12: false }).format(d));

interface EscalaCompleta {
  id: string; funcao: string; status: string; membro_id: string;
  membro: { nome: string };
  culto: { titulo: string; inicio: string; fim: string };
  departamento: { nome: string; coordenador_id: string | null };
}

const SELECT = 'id, funcao, status, membro_id, membro:membros(nome), culto:cultos(titulo, inicio, fim), departamento:departamentos(nome, coordenador_id)';

/** Marca como enviado. Devolve false se já tinha sido enviado. */
async function marcar(escalaId: string, tipo: string): Promise<boolean> {
  const { error } = await sb.from('notificacoes_enviadas').insert({ escala_id: escalaId, tipo });
  return !error;
}

async function enviar(membroId: string, titulo: string, corpo: string, url: string) {
  prepararVapid();
  const { data: subs } = await sb.from('push_inscricoes').select('*').eq('membro_id', membroId);
  let enviados = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title: titulo, body: corpo, url }),
        { TTL: 60 * 60 * 12 },
      );
      enviados++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb.from('push_inscricoes').delete().eq('id', s.id); // aparelho desinstalou
      else console.error('falha ao enviar', code, (e as Error).message);
    }
  }
  return enviados;
}

async function escala(id: string): Promise<EscalaCompleta | null> {
  const { data } = await sb.from('escalas').select(SELECT).eq('id', id).maybeSingle();
  return data as unknown as EscalaCompleta | null;
}

async function avisarNova(id: string) {
  const e = await escala(id);
  if (!e || new Date(e.culto.inicio) < new Date()) return 0;
  if (!(await marcar(e.id, 'nova'))) return 0;
  return enviar(
    e.membro_id,
    'Você foi escalado(a)! 🙌',
    `${e.departamento.nome} · ${e.funcao}\n${e.culto.titulo} · ${quando(e.culto.inicio)} às ${hora(e.culto.inicio)}. Toque para confirmar.`,
    `${SITE}/minhas-escalas`,
  );
}

async function avisarRecusa(id: string) {
  const e = await escala(id);
  if (!e || !e.departamento.coordenador_id || e.departamento.coordenador_id === e.membro_id) return 0;
  if (!(await marcar(e.id, 'recusa'))) return 0;
  return enviar(
    e.departamento.coordenador_id,
    `${e.membro.nome.split(' ')[0]} não pode servir`,
    `${e.departamento.nome} · ${e.funcao} · ${e.culto.titulo} (${quando(e.culto.inicio)} às ${hora(e.culto.inicio)}). Escolha outra pessoa.`,
    `${SITE}/montar-escala`,
  );
}

/** Escalas (não recusadas) de cultos que começam entre de e ate. */
async function escalasEntre(de: string, ate: string): Promise<EscalaCompleta[]> {
  const { data: cultos } = await sb.from('cultos').select('id').gt('inicio', de).lte('inicio', ate);
  const ids = (cultos ?? []).map((c) => c.id);
  if (!ids.length) return [];
  const { data } = await sb.from('escalas').select(SELECT).in('culto_id', ids).neq('status', 'recusado');
  return (data ?? []) as unknown as EscalaCompleta[];
}

async function lembretes() {
  const agora = new Date();
  let total = 0;

  // Véspera: às 19h, avisa de tudo que acontece amanhã
  if (horaLocal(agora) === 19) {
    const amanha = diaIso(new Date(agora.getTime() + 24 * 3600e3));
    const de = new Date(`${amanha}T00:00:00-04:00`).toISOString();
    const ate = new Date(`${amanha}T23:59:59-04:00`).toISOString();
    for (const e of await escalasEntre(de, ate)) {
      if (!(await marcar(e.id, 'vespera'))) continue;
      const pend = e.status === 'pendente' ? ' Você ainda não confirmou.' : '';
      total += await enviar(e.membro_id, 'Amanhã você serve 🙏',
        `${e.departamento.nome} · ${e.funcao} · ${e.culto.titulo} às ${hora(e.culto.inicio)}.${pend}`,
        `${SITE}/minhas-escalas`);
    }
  }

  // Hoje: 3 horas antes
  const ate = new Date(agora.getTime() + 3 * 3600e3).toISOString();
  for (const e of await escalasEntre(agora.toISOString(), ate)) {
    if (!(await marcar(e.id, 'hoje'))) continue;
    total += await enviar(e.membro_id, `Hoje às ${hora(e.culto.inicio)} você serve`,
      `${e.departamento.nome} · ${e.funcao} · ${e.culto.titulo}. Chegue com antecedência!`,
      `${SITE}/inicio`);
  }
  return total;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

Deno.serve(async (req) => {
  // O app pergunta a chave pública para ativar as notificações (não é segredo)
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method === 'GET') {
    return Response.json({ vapidPublicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? null }, { headers: CORS });
  }

  // Envio: só o banco (que conhece o segredo) pode chamar
  const { data: segredo } = await sb.rpc('segredo_notificar');
  if (!segredo || req.headers.get('x-segredo') !== segredo) {
    return new Response('não autorizado', { status: 401 });
  }
  try {
    const corpo = await req.json().catch(() => ({}));
    let enviados = 0;
    if (corpo.tipo === 'nova' && corpo.escala_id) enviados = await avisarNova(corpo.escala_id);
    else if (corpo.tipo === 'recusa' && corpo.escala_id) enviados = await avisarRecusa(corpo.escala_id);
    else if (corpo.tipo === 'lembretes') enviados = await lembretes();
    return Response.json({ ok: true, enviados });
  } catch (e) {
    console.error(e);
    return Response.json({ ok: false, erro: (e as Error).message }, { status: 500 });
  }
});
