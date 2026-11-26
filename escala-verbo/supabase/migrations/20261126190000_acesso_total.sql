-- Pastor, Líder e Supervisor têm o MESMO acesso (total).
-- Secretaria: administrativo (eventos, departamentos, cargos), sem montar escala.
-- Coordenador: só a escala e a equipe do próprio departamento.

create or replace function public.e_gestor()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('pastor','lider','supervisor')
$$;

create or replace function public.pode_cadastrar_evento()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('pastor','lider','supervisor','secretaria')
$$;

create or replace function public.pode_editar_escala(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select e_gestor()
      or exists (select 1 from departamentos d where d.id = dep and d.coordenador_id = auth.uid())
$$;

create or replace function public.gerencia_departamento(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('pastor','lider','supervisor','secretaria')
$$;

create or replace function public.pode_definir_cargos()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('pastor','lider','supervisor','secretaria')
$$;

create or replace function public.existe_administrador()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from membros where cargo in ('pastor','lider','supervisor','secretaria') and ativo)
$$;

create or replace function public.proteger_cargo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.primeiro_admin', true), '') <> 'sim'
     and (new.cargo is distinct from old.cargo
          or new.superior_id is distinct from old.superior_id
          or new.ativo is distinct from old.ativo)
     and not pode_definir_cargos() then
    raise exception 'SEM_PERMISSAO: só Pastor, Líder, Supervisor ou Secretaria podem mudar cargos.';
  end if;
  new.email := old.email;
  return new;
end $$;

drop policy if exists membros_editar on membros;
create policy membros_editar on membros for update to authenticated
  using (id = auth.uid() or pode_definir_cargos())
  with check (id = auth.uid() or pode_definir_cargos());

drop policy if exists dep_criar on departamentos;
create policy dep_criar on departamentos for insert to authenticated
  with check (tem_cargo('pastor','lider','supervisor','secretaria'));

drop policy if exists dep_apagar on departamentos;
create policy dep_apagar on departamentos for delete to authenticated
  using (tem_cargo('pastor','lider','supervisor','secretaria'));
