-- Troca de escala entre voluntários + desativar pessoa.

-- ---------------------------------------------------------------------
-- Trocas
-- ---------------------------------------------------------------------
create table if not exists trocas (
  id              uuid primary key default gen_random_uuid(),
  escala_id       uuid not null references escalas(id) on delete cascade,
  solicitante_id  uuid not null references membros(id) on delete cascade,
  substituto_id   uuid references membros(id) on delete set null, -- vazio = qualquer pessoa da equipe
  mensagem        text,
  status          text not null default 'aberta' check (status in ('aberta','aceita','recusada','cancelada')),
  criado_em       timestamptz not null default now(),
  resolvido_em    timestamptz
);
create unique index if not exists trocas_uma_aberta on trocas (escala_id) where status = 'aberta';

alter table trocas enable row level security;
drop policy if exists trocas_ler on trocas;
create policy trocas_ler on trocas for select to authenticated using (true);
grant select on trocas to authenticated;
grant all on trocas to service_role;
-- inserir/alterar só pelas funções abaixo

-- Durante uma troca aceita, a escala muda de dono sem passar pela regra
-- "voluntário só mexe no próprio status". A regra de conflito continua valendo.
create or replace function public.validar_escala()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  c        cultos;
  outro    record;
  em_troca boolean := coalesce(current_setting('app.troca', true), '') = 'sim';
begin
  if tg_op = 'UPDATE' and auth.uid() is not null and not em_troca and not pode_editar_escala(old.departamento_id) then
    if old.membro_id <> auth.uid()
       or new.culto_id <> old.culto_id
       or new.departamento_id <> old.departamento_id
       or new.membro_id <> old.membro_id
       or new.funcao <> old.funcao then
      raise exception 'SEM_PERMISSAO: você só pode confirmar ou recusar a sua própria escala.';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and new.membro_id = old.membro_id and new.culto_id = old.culto_id then
    return new; -- só mudou status/função: não precisa checar conflito
  end if;

  select * into c from cultos where id = new.culto_id;
  select d.nome as dep, o.titulo into outro
  from escalas e
  join cultos o        on o.id = e.culto_id
  join departamentos d on d.id = e.departamento_id
  where e.membro_id = new.membro_id
    and e.id <> new.id
    and tstzrange(o.inicio, o.fim) && tstzrange(c.inicio, c.fim)
  limit 1;
  if found then
    raise exception 'CONFLITO_HORARIO: % já está escalado(a) em % neste horário (%).',
      (select nome from membros where id = new.membro_id), outro.dep, outro.titulo;
  end if;
  return new;
end $$;

create or replace function public.pedir_troca(p_escala uuid, p_substituto uuid default null, p_mensagem text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e escalas; c cultos; tid uuid;
begin
  select * into e from escalas where id = p_escala;
  if not found or e.membro_id <> auth.uid() then
    raise exception 'SEM_PERMISSAO: só quem está escalado pode pedir troca.';
  end if;
  select * into c from cultos where id = e.culto_id;
  if c.inicio <= now() then raise exception 'SEM_PERMISSAO: esse culto já começou.'; end if;
  if p_substituto is not null then
    if p_substituto = auth.uid() then raise exception 'SEM_PERMISSAO: escolha outra pessoa.'; end if;
    if not exists (select 1 from membro_departamentos
                   where membro_id = p_substituto and departamento_id = e.departamento_id) then
      raise exception 'SEM_PERMISSAO: a pessoa escolhida não é da equipe deste time.';
    end if;
  end if;
  update trocas set status = 'cancelada', resolvido_em = now() where escala_id = p_escala and status = 'aberta';
  insert into trocas (escala_id, solicitante_id, substituto_id, mensagem)
  values (p_escala, auth.uid(), p_substituto, nullif(trim(coalesce(p_mensagem, '')), ''))
  returning id into tid;
  return tid;
end $$;

create or replace function public.aceitar_troca(p_troca uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare t trocas; e escalas;
begin
  select * into t from trocas where id = p_troca for update;
  if not found or t.status <> 'aberta' then
    raise exception 'SEM_PERMISSAO: esse pedido de troca não está mais aberto.';
  end if;
  if t.solicitante_id = auth.uid() then raise exception 'SEM_PERMISSAO: você não pode aceitar o próprio pedido.'; end if;
  select * into e from escalas where id = t.escala_id;
  if t.substituto_id is not null and t.substituto_id <> auth.uid() then
    raise exception 'SEM_PERMISSAO: esse pedido foi feito para outra pessoa.';
  end if;
  if t.substituto_id is null and not exists (select 1 from membro_departamentos
       where membro_id = auth.uid() and departamento_id = e.departamento_id) then
    raise exception 'SEM_PERMISSAO: só quem é da equipe deste time pode aceitar.';
  end if;
  perform set_config('app.troca', 'sim', true);
  update escalas set membro_id = auth.uid(), status = 'confirmado', motivo_recusa = null where id = e.id;
  perform set_config('app.troca', '', true);
  update trocas set status = 'aceita', substituto_id = auth.uid(), resolvido_em = now() where id = t.id;
  return true;
end $$;

create or replace function public.recusar_troca(p_troca uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update trocas set status = 'recusada', resolvido_em = now()
  where id = p_troca and status = 'aberta' and substituto_id = auth.uid();
  if not found then raise exception 'SEM_PERMISSAO: só a pessoa convidada pode recusar este pedido.'; end if;
  return true;
end $$;

create or replace function public.cancelar_troca(p_troca uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update trocas set status = 'cancelada', resolvido_em = now()
  where id = p_troca and status = 'aberta' and solicitante_id = auth.uid();
  if not found then raise exception 'SEM_PERMISSAO: só quem pediu pode cancelar.'; end if;
  return true;
end $$;

grant execute on function public.pedir_troca(uuid, uuid, text) to authenticated;
grant execute on function public.aceitar_troca(uuid) to authenticated;
grant execute on function public.recusar_troca(uuid) to authenticated;
grant execute on function public.cancelar_troca(uuid) to authenticated;

-- Avisos no celular sobre trocas
create or replace function public.ao_trocar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform chamar_notificar(jsonb_build_object('tipo', 'troca_pedido', 'troca_id', new.id));
  elsif new.status = 'aceita' and old.status <> 'aceita' then
    perform chamar_notificar(jsonb_build_object('tipo', 'troca_aceita', 'troca_id', new.id));
  end if;
  return new;
end $$;
drop trigger if exists trg_avisar_troca on trocas;
create trigger trg_avisar_troca after insert or update of status on trocas
  for each row execute function public.ao_trocar();

-- ---------------------------------------------------------------------
-- Desativar / reativar pessoa
-- Ao desativar: tira das escalas futuras, cancela trocas e para os avisos.
-- ---------------------------------------------------------------------
create or replace function public.definir_ativo(p_membro uuid, p_ativo boolean)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not pode_definir_cargos() then
    raise exception 'SEM_PERMISSAO: só a liderança pode desativar pessoas.';
  end if;
  if p_membro = auth.uid() and not p_ativo then
    raise exception 'SEM_PERMISSAO: você não pode desativar a si mesmo.';
  end if;
  update membros set ativo = p_ativo where id = p_membro;
  if not p_ativo then
    delete from escalas e using cultos c
    where e.culto_id = c.id and e.membro_id = p_membro and c.inicio > now();
    get diagnostics n = row_count;
    update trocas set status = 'cancelada', resolvido_em = now()
    where status = 'aberta' and (solicitante_id = p_membro or substituto_id = p_membro);
    delete from push_inscricoes where membro_id = p_membro;
  end if;
  return n;
end $$;
grant execute on function public.definir_ativo(uuid, boolean) to authenticated;
