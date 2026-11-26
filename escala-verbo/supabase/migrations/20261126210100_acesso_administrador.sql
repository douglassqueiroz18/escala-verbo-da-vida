-- Administrador tem acesso total, igual a Pastor, Líder e Supervisor.

create or replace function public.e_gestor()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('administrador','pastor','lider','supervisor')
$$;

create or replace function public.pode_cadastrar_evento()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('administrador','pastor','lider','supervisor','secretaria')
$$;

create or replace function public.gerencia_departamento(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('administrador','pastor','lider','supervisor','secretaria')
$$;

create or replace function public.pode_definir_cargos()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('administrador','pastor','lider','supervisor','secretaria')
$$;

create or replace function public.existe_administrador()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from membros
                 where cargo in ('administrador','pastor','lider','supervisor','secretaria') and ativo)
$$;

-- Botão de primeiro acesso agora cria um Administrador
create or replace function public.assumir_administracao()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'SEM_PERMISSAO: entre no sistema primeiro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('assumir_administracao'));
  if existe_administrador() then
    raise exception 'SEM_PERMISSAO: o sistema já tem um administrador. Peça a ele para mudar seu cargo.';
  end if;
  perform set_config('app.primeiro_admin', 'sim', true);
  update membros set cargo = 'administrador' where id = auth.uid();
  perform set_config('app.primeiro_admin', '', true);
  return true;
end $$;

create or replace function public.proteger_cargo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.primeiro_admin', true), '') <> 'sim'
     and (new.cargo is distinct from old.cargo
          or new.superior_id is distinct from old.superior_id
          or new.ativo is distinct from old.ativo)
     and not pode_definir_cargos() then
    raise exception 'SEM_PERMISSAO: só Administrador, Pastor, Líder, Supervisor ou Secretaria podem mudar cargos.';
  end if;
  new.email := old.email;
  return new;
end $$;

drop policy if exists dep_criar on departamentos;
create policy dep_criar on departamentos for insert to authenticated
  with check (tem_cargo('administrador','pastor','lider','supervisor','secretaria'));

drop policy if exists dep_apagar on departamentos;
create policy dep_apagar on departamentos for delete to authenticated
  using (tem_cargo('administrador','pastor','lider','supervisor','secretaria'));
