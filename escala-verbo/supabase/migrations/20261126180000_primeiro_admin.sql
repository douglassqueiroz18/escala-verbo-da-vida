-- Primeiro acesso: enquanto não existir Pastor nem Secretaria,
-- quem estiver logado pode se tornar Pastor pela tela inicial.

create or replace function public.existe_administrador()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from membros where cargo in ('pastor','secretaria') and ativo)
$$;

-- Proteção de cargo, agora com exceção só para o primeiro administrador
create or replace function public.proteger_cargo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.primeiro_admin', true), '') <> 'sim'
     and (new.cargo is distinct from old.cargo
          or new.superior_id is distinct from old.superior_id
          or new.ativo is distinct from old.ativo)
     and not tem_cargo('pastor','secretaria') then
    raise exception 'SEM_PERMISSAO: só Pastor ou Secretaria podem mudar cargos.';
  end if;
  new.email := old.email;
  return new;
end $$;

create or replace function public.assumir_administracao()
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'SEM_PERMISSAO: entre no sistema primeiro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('assumir_administracao')); -- evita dois ao mesmo tempo
  if existe_administrador() then
    raise exception 'SEM_PERMISSAO: a igreja já tem um administrador. Peça a ele para mudar seu cargo.';
  end if;
  perform set_config('app.primeiro_admin', 'sim', true);
  update membros set cargo = 'pastor' where id = auth.uid();
  perform set_config('app.primeiro_admin', '', true);
  return true;
end $$;

grant execute on function public.existe_administrador() to authenticated;
grant execute on function public.assumir_administracao() to authenticated;
