-- Link de convite para um time (vale 7 dias, várias pessoas podem usar).
-- Quem cria a conta pelo link já entra na equipe do time.

create table if not exists convites (
  id              uuid primary key default gen_random_uuid(),
  codigo          text not null unique,
  departamento_id uuid not null references departamentos(id) on delete cascade,
  criado_por      uuid references membros(id) on delete set null default auth.uid(),
  criado_em       timestamptz not null default now(),
  expira_em       timestamptz not null default now() + interval '7 days',
  usos            int not null default 0,
  ativo           boolean not null default true
);

alter table convites enable row level security;
drop policy if exists convites_ler on convites;
create policy convites_ler on convites for select to authenticated using (pode_editar_equipe(departamento_id));
grant select on convites to authenticated;
grant all on convites to service_role;

-- Cria (ou reaproveita) o link do time
create or replace function public.criar_convite(p_departamento uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_codigo text;
begin
  if not pode_editar_equipe(p_departamento) then
    raise exception 'SEM_PERMISSAO: só quem coordena o time pode convidar.';
  end if;
  -- reaproveita um link ainda válido por pelo menos 2 dias
  select codigo into v_codigo from convites
  where departamento_id = p_departamento and ativo and expira_em > now() + interval '2 days'
  order by expira_em desc limit 1;
  if v_codigo is not null then return v_codigo; end if;
  v_codigo := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into convites (codigo, departamento_id) values (v_codigo, p_departamento);
  return v_codigo;
end $$;

create or replace function public.cancelar_convite(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update convites set ativo = false
  where id = p_id and pode_editar_equipe(departamento_id);
  if not found then raise exception 'SEM_PERMISSAO: você não pode cancelar este convite.'; end if;
end $$;

-- Usado na tela de login, antes de a pessoa ter conta (por isso também para "anon")
create or replace function public.info_convite(p_codigo text)
returns table (time_nome text, valido boolean) language sql stable security definer set search_path = public as $$
  select d.nome, (c.ativo and c.expira_em > now())
  from convites c join departamentos d on d.id = c.departamento_id
  where c.codigo = p_codigo
$$;

-- Coloca a pessoa logada na equipe do convite
create or replace function public.usar_convite(p_codigo text)
returns text language plpgsql security definer set search_path = public as $$
declare c convites; v_nome text;
begin
  if auth.uid() is null then raise exception 'SEM_PERMISSAO: entre no sistema primeiro.'; end if;
  select * into c from convites where codigo = p_codigo;
  if not found then raise exception 'SEM_PERMISSAO: convite não encontrado.'; end if;
  if not c.ativo or c.expira_em <= now() then
    raise exception 'SEM_PERMISSAO: este convite expirou. Peça um link novo ao coordenador.';
  end if;
  insert into membro_departamentos (membro_id, departamento_id) values (auth.uid(), c.departamento_id)
  on conflict do nothing;
  if found then update convites set usos = usos + 1 where id = c.id; end if;
  select nome into v_nome from departamentos where id = c.departamento_id;
  return v_nome;
end $$;

grant execute on function public.criar_convite(uuid) to authenticated;
grant execute on function public.cancelar_convite(uuid) to authenticated;
grant execute on function public.info_convite(text) to anon, authenticated;
grant execute on function public.usar_convite(text) to authenticated;

-- Conta criada por e-mail com convite: entra na equipe já na criação
-- (funciona mesmo se a pessoa confirmar o e-mail em outro aparelho)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare c convites;
begin
  insert into membros (id, nome, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'full_name',
             new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do nothing;

  select * into c from convites
  where codigo = new.raw_user_meta_data->>'convite' and ativo and expira_em > now();
  if found then
    insert into membro_departamentos (membro_id, departamento_id) values (new.id, c.departamento_id)
    on conflict do nothing;
    update convites set usos = usos + 1 where id = c.id;
  end if;
  return new;
end $$;
