-- Notificações no celular (Web Push), sem custo.
-- 1) quando a pessoa é escalada  2) véspera às 19h  3) 3 horas antes
-- 4) aviso ao coordenador quando alguém marca "Não posso ir"

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Aparelhos que aceitaram receber notificações
create table if not exists push_inscricoes (
  id         uuid primary key default gen_random_uuid(),
  membro_id  uuid not null references membros(id) on delete cascade default auth.uid(),
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  criado_em  timestamptz not null default now()
);
alter table push_inscricoes enable row level security;
drop policy if exists push_ler on push_inscricoes;
drop policy if exists push_criar on push_inscricoes;
drop policy if exists push_editar on push_inscricoes;
drop policy if exists push_apagar on push_inscricoes;
create policy push_ler on push_inscricoes for select to authenticated using (membro_id = auth.uid());
create policy push_criar on push_inscricoes for insert to authenticated with check (membro_id = auth.uid());
create policy push_editar on push_inscricoes for update to authenticated using (membro_id = auth.uid()) with check (membro_id = auth.uid());
create policy push_apagar on push_inscricoes for delete to authenticated using (membro_id = auth.uid());
grant select, insert, update, delete on push_inscricoes to authenticated;

-- Evita mandar o mesmo aviso duas vezes
create table if not exists notificacoes_enviadas (
  escala_id  uuid not null references escalas(id) on delete cascade,
  tipo       text not null,  -- nova | vespera | hoje | recusa
  enviado_em timestamptz not null default now(),
  primary key (escala_id, tipo)
);
alter table notificacoes_enviadas enable row level security; -- só a função (chave secreta) acessa

-- Configuração privada: fora da API, ninguém de fora lê
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
create table if not exists privado.config (chave text primary key, valor text not null);

-- Segredo que a função confere em cada chamada (gerado aqui, nunca sai do banco)
insert into privado.config (chave, valor)
values ('notificar_segredo', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;

-- Endereço da função (projeto zmlduixmurgodmmjrsfm)
insert into privado.config (chave, valor)
values ('notificar_url', 'https://zmlduixmurgodmmjrsfm.supabase.co/functions/v1/notificar')
on conflict (chave) do nothing;

-- A função de envio confere o segredo por aqui (só com a chave secreta)
create or replace function public.segredo_notificar()
returns text language sql stable security definer set search_path = privado, public as $$
  select valor from privado.config where chave = 'notificar_segredo'
$$;
revoke execute on function public.segredo_notificar() from public, anon, authenticated;
grant execute on function public.segredo_notificar() to service_role;
grant all on push_inscricoes, notificacoes_enviadas to service_role;

-- Chama a função de envio pela internet (pg_net, assíncrono)
create or replace function public.chamar_notificar(corpo jsonb)
returns void language plpgsql security definer set search_path = public, privado, extensions as $$
declare
  v_url text := (select valor from privado.config where chave = 'notificar_url');
  v_seg text := (select valor from privado.config where chave = 'notificar_segredo');
begin
  if v_url is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := corpo,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-segredo', v_seg)
  );
exception when others then
  -- nunca impedir a escala de ser salva por falha no aviso
  raise warning 'chamar_notificar falhou: %', sqlerrm;
end $$;
revoke execute on function public.chamar_notificar(jsonb) from public, anon, authenticated;

-- 1) Pessoa escalada
create or replace function public.ao_escalar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform chamar_notificar(jsonb_build_object('tipo', 'nova', 'escala_id', new.id));
  return new;
end $$;
drop trigger if exists trg_avisar_escala on escalas;
create trigger trg_avisar_escala after insert on escalas
  for each row execute function public.ao_escalar();

-- 4) "Não posso ir" -> avisa o coordenador
create or replace function public.ao_recusar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'recusado' and old.status is distinct from 'recusado' then
    delete from notificacoes_enviadas where escala_id = new.id and tipo = 'recusa';
    perform chamar_notificar(jsonb_build_object('tipo', 'recusa', 'escala_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists trg_avisar_recusa on escalas;
create trigger trg_avisar_recusa after update of status on escalas
  for each row execute function public.ao_recusar();

-- 2) e 3) Lembretes: verifica a cada 15 minutos
do $$ begin
  perform cron.unschedule('lembretes-escala');
exception when others then null; end $$;
select cron.schedule('lembretes-escala', '*/15 * * * *',
  $$ select public.chamar_notificar('{"tipo":"lembretes"}'::jsonb) $$);

-- O app registra o aparelho por aqui (troca de dono se outra pessoa logar no mesmo celular)
create or replace function public.registrar_push(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'SEM_PERMISSAO: entre no sistema primeiro.'; end if;
  insert into push_inscricoes (membro_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set membro_id = excluded.membro_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
grant execute on function public.registrar_push(text, text, text) to authenticated;
