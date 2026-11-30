-- =====================================================================
-- Escala · Verbo da Vida Três Lagoas — banco de dados (Supabase)
-- Rode este arquivo INTEIRO no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem quebrar (usa "if not exists" / "or replace").
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
do $$ begin
  create type cargo as enum ('voluntario','coordenador','lider','supervisor','pastor','secretaria','administrador');
exception when duplicate_object then null; end $$;

do $$ begin
  create type tipo_culto as enum ('culto','evento','reuniao');
exception when duplicate_object then null; end $$;

do $$ begin
  create type status_escala as enum ('pendente','confirmado','recusado');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------

-- Hierarquia: voluntario -> coordenador -> lider -> supervisor -> pastor
-- secretaria = apoio administrativo, fora da hierarquia.
create table if not exists membros (
  id           uuid primary key references auth.users(id) on delete cascade,
  nome         text not null,
  email        text not null unique,
  telefone     text,
  cargo        cargo not null default 'voluntario',
  superior_id  uuid references membros(id) on delete set null, -- a quem responde
  ativo        boolean not null default true,
  criado_em    timestamptz not null default now()
);

create table if not exists departamentos (
  id              uuid primary key default gen_random_uuid(),
  nome            text not null unique,
  coordenador_id  uuid references membros(id) on delete set null, -- 1 coordenador por departamento
  lider_id        uuid references membros(id) on delete set null, -- líder responsável
  vagas_padrao    int not null default 0,                          -- vagas sugeridas em cada culto
  criado_em       timestamptz not null default now()
);

-- Funções dentro do departamento (Vocal, Violão, Projeção...)
create table if not exists funcoes (
  id               uuid primary key default gen_random_uuid(),
  departamento_id  uuid not null references departamentos(id) on delete cascade,
  nome             text not null,
  unique (departamento_id, nome)
);

-- Quem faz parte de cada equipe
create table if not exists membro_departamentos (
  membro_id        uuid not null references membros(id) on delete cascade,
  departamento_id  uuid not null references departamentos(id) on delete cascade,
  primary key (membro_id, departamento_id)
);

-- Cultos e eventos da programação
create table if not exists cultos (
  id            uuid primary key default gen_random_uuid(),
  titulo        text not null,
  tipo          tipo_culto not null default 'culto',
  inicio        timestamptz not null,
  fim           timestamptz not null,
  local         text,
  descricao     text,
  prazo_escala  date,
  criado_por    uuid references membros(id) on delete set null default auth.uid(),
  criado_em     timestamptz not null default now(),
  check (fim > inicio)
);
create index if not exists cultos_inicio_idx on cultos (inicio);

-- Departamentos que servem em cada culto e quantas vagas
create table if not exists culto_departamentos (
  culto_id         uuid not null references cultos(id) on delete cascade,
  departamento_id  uuid not null references departamentos(id) on delete cascade,
  vagas            int not null default 0,
  primary key (culto_id, departamento_id)
);

-- A escala em si
create table if not exists escalas (
  id               uuid primary key default gen_random_uuid(),
  culto_id         uuid not null references cultos(id) on delete cascade,
  departamento_id  uuid not null references departamentos(id) on delete cascade,
  membro_id        uuid not null references membros(id) on delete cascade,
  funcao           text not null,
  status           status_escala not null default 'pendente',
  motivo_recusa    text,
  criado_por       uuid references membros(id) on delete set null default auth.uid(),
  criado_em        timestamptz not null default now(),
  -- REGRA: a pessoa serve em UM departamento por culto
  constraint um_departamento_por_culto unique (culto_id, membro_id)
);
create index if not exists escalas_membro_idx on escalas (membro_id);

-- Dias em que a pessoa avisou que não pode servir
create table if not exists indisponibilidades (
  id         uuid primary key default gen_random_uuid(),
  membro_id  uuid not null references membros(id) on delete cascade default auth.uid(),
  data       date not null,
  motivo     text,
  unique (membro_id, data)
);

-- ---------------------------------------------------------------------
-- Funções de permissão (usadas nas regras de segurança)
-- ---------------------------------------------------------------------
create or replace function public.tem_cargo(variadic cargos cargo[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select m.cargo = any(cargos) from membros m where m.id = auth.uid() and m.ativo), false)
$$;

-- Quem cadastra cultos e eventos: Pastor, Secretaria ou Líder.
-- Para liberar o Supervisor também, acrescente 'supervisor' na lista abaixo.
create or replace function public.pode_cadastrar_evento()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('lider','pastor','secretaria')
$$;

-- Quem monta a escala de um departamento:
-- coordenador dele, líder dele, supervisor do líder dele, ou pastor.
create or replace function public.pode_editar_escala(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from departamentos d
    join membros eu on eu.id = auth.uid() and eu.ativo
    left join membros l on l.id = d.lider_id
    where d.id = dep and (
      eu.cargo = 'pastor'
      or d.coordenador_id = eu.id
      or d.lider_id = eu.id
      or (eu.cargo = 'supervisor' and l.superior_id = eu.id)
    )
  )
$$;

-- Quem administra um departamento (nome, coordenador, líder)
create or replace function public.gerencia_departamento(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('pastor','secretaria','supervisor')
      or exists (select 1 from departamentos d where d.id = dep and d.lider_id = auth.uid())
$$;

-- Quem mexe na equipe (pessoas e funções) de um departamento
create or replace function public.pode_editar_equipe(dep uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select gerencia_departamento(dep)
      or exists (select 1 from departamentos d where d.id = dep and d.coordenador_id = auth.uid())
$$;

-- ---------------------------------------------------------------------
-- Gatilhos
-- ---------------------------------------------------------------------

-- Cria o membro automaticamente quando alguém cria conta (e-mail ou Google)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into membros (id, nome, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'full_name',
             new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Só Pastor ou Secretaria mudam cargo, superior e status ativo
create or replace function public.proteger_cargo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and (new.cargo is distinct from old.cargo
          or new.superior_id is distinct from old.superior_id
          or new.ativo is distinct from old.ativo)
     and not tem_cargo('pastor','secretaria') then
    raise exception 'SEM_PERMISSAO: só Pastor ou Secretaria podem mudar cargos.';
  end if;
  new.email := old.email;
  return new;
end $$;

drop trigger if exists trg_proteger_cargo on membros;
create trigger trg_proteger_cargo
  before update on membros
  for each row execute function public.proteger_cargo();

-- Regra de conflito: ninguém serve em dois lugares ao mesmo tempo.
-- Cobre o mesmo culto (outro departamento) e cultos/eventos com horário sobreposto.
create or replace function public.validar_escala()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  c      cultos;
  outro  record;
begin
  -- Voluntário comum: só pode confirmar/recusar a própria escala
  if tg_op = 'UPDATE' and auth.uid() is not null and not pode_editar_escala(old.departamento_id) then
    if old.membro_id <> auth.uid()
       or new.culto_id <> old.culto_id
       or new.departamento_id <> old.departamento_id
       or new.membro_id <> old.membro_id
       or new.funcao <> old.funcao then
      raise exception 'SEM_PERMISSAO: você só pode confirmar ou recusar a sua própria escala.';
    end if;
    return new;
  end if;

  select * into c from cultos where id = new.culto_id;

  select d.nome as dep, o.titulo
    into outro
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

drop trigger if exists trg_validar_escala on escalas;
create trigger trg_validar_escala
  before insert or update on escalas
  for each row execute function public.validar_escala();

-- ---------------------------------------------------------------------
-- Gerar cultos fixos: Quinta 20h · Domingo 10h · Domingo 19h
-- Uso: select gerar_cultos_padrao(current_date, current_date + 60);
-- ---------------------------------------------------------------------
create or replace function public.criar_culto_padrao(p_titulo text, p_inicio timestamptz, p_fim timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if exists (select 1 from cultos where inicio = p_inicio and tipo = 'culto') then
    return 0;
  end if;
  insert into cultos (titulo, tipo, inicio, fim, local)
  values (p_titulo, 'culto', p_inicio, p_fim, 'Templo · Av. Baldomero Leituga, 3700')
  returning id into cid;
  insert into culto_departamentos (culto_id, departamento_id, vagas)
  select cid, d.id, d.vagas_padrao from departamentos d where d.vagas_padrao > 0;
  return 1;
end $$;

create or replace function public.gerar_cultos_padrao(de date, ate date)
returns int language plpgsql security definer set search_path = public as $$
declare
  d  date;
  n  int := 0;
  tz text := 'America/Campo_Grande';
begin
  if auth.uid() is not null and not pode_cadastrar_evento() then
    raise exception 'SEM_PERMISSAO: só Pastor, Secretaria ou Líder cadastram cultos.';
  end if;
  for d in select generate_series(de, ate, interval '1 day')::date loop
    if extract(dow from d) = 4 then
      n := n + criar_culto_padrao('Culto de Quinta', (d + time '20:00') at time zone tz, (d + time '22:00') at time zone tz);
    elsif extract(dow from d) = 0 then
      n := n + criar_culto_padrao('Culto de Domingo', (d + time '10:00') at time zone tz, (d + time '12:00') at time zone tz);
      n := n + criar_culto_padrao('Culto de Domingo', (d + time '19:00') at time zone tz, (d + time '21:00') at time zone tz);
    end if;
  end loop;
  return n;
end $$;

revoke execute on function public.criar_culto_padrao(text, timestamptz, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Segurança (Row Level Security)
-- ---------------------------------------------------------------------
alter table membros              enable row level security;
alter table departamentos        enable row level security;
alter table funcoes              enable row level security;
alter table membro_departamentos enable row level security;
alter table cultos               enable row level security;
alter table culto_departamentos  enable row level security;
alter table escalas              enable row level security;
alter table indisponibilidades   enable row level security;

-- Recria as políticas do zero
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

-- membros
create policy membros_ler on membros for select to authenticated using (true);
create policy membros_editar on membros for update to authenticated
  using (id = auth.uid() or tem_cargo('pastor','secretaria'))
  with check (id = auth.uid() or tem_cargo('pastor','secretaria'));

-- departamentos
create policy dep_ler on departamentos for select to authenticated using (true);
create policy dep_criar on departamentos for insert to authenticated
  with check (tem_cargo('pastor','secretaria','supervisor','lider'));
create policy dep_editar on departamentos for update to authenticated
  using (gerencia_departamento(id)) with check (gerencia_departamento(id));
create policy dep_apagar on departamentos for delete to authenticated
  using (tem_cargo('pastor','secretaria','supervisor'));

-- funções e equipe
create policy fun_ler on funcoes for select to authenticated using (true);
create policy fun_criar on funcoes for insert to authenticated with check (pode_editar_equipe(departamento_id));
create policy fun_apagar on funcoes for delete to authenticated using (pode_editar_equipe(departamento_id));

create policy eq_ler on membro_departamentos for select to authenticated using (true);
create policy eq_criar on membro_departamentos for insert to authenticated with check (pode_editar_equipe(departamento_id));
create policy eq_apagar on membro_departamentos for delete to authenticated using (pode_editar_equipe(departamento_id));

-- cultos e eventos
create policy cul_ler on cultos for select to authenticated using (true);
create policy cul_criar on cultos for insert to authenticated with check (pode_cadastrar_evento());
create policy cul_editar on cultos for update to authenticated using (pode_cadastrar_evento()) with check (pode_cadastrar_evento());
create policy cul_apagar on cultos for delete to authenticated using (pode_cadastrar_evento());

create policy cd_ler on culto_departamentos for select to authenticated using (true);
create policy cd_criar on culto_departamentos for insert to authenticated with check (pode_cadastrar_evento());
create policy cd_editar on culto_departamentos for update to authenticated using (pode_cadastrar_evento()) with check (pode_cadastrar_evento());
create policy cd_apagar on culto_departamentos for delete to authenticated using (pode_cadastrar_evento());

-- escalas
create policy esc_ler on escalas for select to authenticated using (true);
create policy esc_criar on escalas for insert to authenticated with check (pode_editar_escala(departamento_id));
create policy esc_editar on escalas for update to authenticated
  using (pode_editar_escala(departamento_id) or membro_id = auth.uid())
  with check (pode_editar_escala(departamento_id) or membro_id = auth.uid());
create policy esc_apagar on escalas for delete to authenticated using (pode_editar_escala(departamento_id));

-- indisponibilidades
create policy ind_ler on indisponibilidades for select to authenticated using (true);
create policy ind_criar on indisponibilidades for insert to authenticated with check (membro_id = auth.uid());
create policy ind_apagar on indisponibilidades for delete to authenticated using (membro_id = auth.uid());

-- Acesso do app às tabelas (as regras acima continuam valendo linha a linha)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.gerar_cultos_padrao(date, date) to authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------
-- Dados iniciais (pode editar depois pelo sistema)
-- ---------------------------------------------------------------------
insert into departamentos (nome, vagas_padrao) values
  ('Louvor', 6), ('Mídia', 3), ('Som e Iluminação', 2), ('Recepção', 6),
  ('Kids', 4), ('Diaconato', 5), ('Intercessão', 2)
on conflict (nome) do nothing;

insert into funcoes (departamento_id, nome)
select d.id, f.nome
from departamentos d
join (values
  ('Louvor','Ministro'), ('Louvor','Vocal'), ('Louvor','Violão'), ('Louvor','Guitarra'),
  ('Louvor','Teclado'), ('Louvor','Baixo'), ('Louvor','Bateria'),
  ('Mídia','Projeção'), ('Mídia','Câmera'), ('Mídia','Transmissão'), ('Mídia','Fotografia'),
  ('Som e Iluminação','Mesa de som'), ('Som e Iluminação','Iluminação'),
  ('Recepção','Porta principal'), ('Recepção','Boas-vindas'), ('Recepção','Estacionamento'),
  ('Kids','Sala 0–3 anos'), ('Kids','Sala 4–7 anos'), ('Kids','Sala 8–11 anos'), ('Kids','Apoio'),
  ('Diaconato','Ceia'), ('Diaconato','Ofertório'), ('Diaconato','Apoio no culto'),
  ('Intercessão','Intercessão')
) as f(dep, nome) on f.dep = d.nome
on conflict do nothing;

-- Cultos fixos dos próximos 3 meses
select gerar_cultos_padrao(current_date, current_date + 90);

-- ---------------------------------------------------------------------
-- DEPOIS de criar sua conta no sistema, rode a linha abaixo trocando o
-- e-mail, para você virar Pastor (ou 'secretaria') e liberar a gestão:
--
-- update membros set cargo = 'pastor' where email = 'seu@email.com';
-- ---------------------------------------------------------------------

-- =====================================================================
-- (incluído depois) Primeiro administrador pela tela
-- =====================================================================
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

-- =====================================================================
-- (incluído depois) Pastor, Líder e Supervisor com o mesmo acesso
-- =====================================================================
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

-- =====================================================================
-- (incluído depois) Departamentos TIMES reais
-- =====================================================================
-- Departamentos (TIMES) reais da Verbo da Vida Três Lagoas.
-- Renomeia os antigos para manter equipes/escalas já cadastradas e cria os novos.

do $$
declare par record;
begin
  for par in select * from (values
    ('Louvor', 'Música'),
    ('Kids', 'Departamento Infantil'),
    ('Mídia', 'Comunicação'),
    ('Som e Iluminação', 'Produção')
  ) as t(antigo, novo) loop
    if not exists (select 1 from departamentos where nome = par.novo) then
      update departamentos set nome = par.novo where nome = par.antigo;
    end if;
  end loop;
end $$;

-- Intercessão não está na lista de times (só apaga se não tiver escala)
delete from departamentos d
where d.nome = 'Intercessão' and not exists (select 1 from escalas e where e.departamento_id = d.id);

-- Os 10 times, com vagas sugeridas por culto (dá para mudar na tela Departamentos)
insert into departamentos (nome, vagas_padrao) values
  ('Música', 6), ('Produção', 3), ('Recepção', 4), ('Criação', 1),
  ('Manutenção e Limpeza', 2), ('Central', 2), ('Diaconato', 4),
  ('Staff', 3), ('Departamento Infantil', 4), ('Comunicação', 3)
on conflict (nome) do nothing;

-- Funções sugeridas (editáveis em Departamentos / Minha equipe)
delete from funcoes f using departamentos d
where f.departamento_id = d.id and (d.nome, f.nome) in (
  ('Comunicação', 'Projeção'), ('Recepção', 'Estacionamento')
);

insert into funcoes (departamento_id, nome)
select d.id, f.nome
from departamentos d
join (values
  ('Música','Ministro'), ('Música','Vocal'), ('Música','Violão'), ('Música','Guitarra'),
  ('Música','Teclado'), ('Música','Baixo'), ('Música','Bateria'),
  ('Produção','Mesa de som'), ('Produção','Iluminação'), ('Produção','Projeção'), ('Produção','Palco'),
  ('Recepção','Porta principal'), ('Recepção','Boas-vindas'), ('Recepção','Acomodação'),
  ('Criação','Design'), ('Criação','Edição de vídeo'),
  ('Manutenção e Limpeza','Limpeza'), ('Manutenção e Limpeza','Manutenção'), ('Manutenção e Limpeza','Organização'),
  ('Central','Atendimento'), ('Central','Informações'),
  ('Diaconato','Ceia'), ('Diaconato','Ofertório'), ('Diaconato','Apoio no culto'),
  ('Staff','Apoio geral'), ('Staff','Estacionamento'), ('Staff','Segurança'),
  ('Departamento Infantil','Sala 0–3 anos'), ('Departamento Infantil','Sala 4–7 anos'),
  ('Departamento Infantil','Sala 8–11 anos'), ('Departamento Infantil','Apoio'),
  ('Comunicação','Fotografia'), ('Comunicação','Câmera'), ('Comunicação','Transmissão'), ('Comunicação','Redes sociais')
) as f(dep, nome) on f.dep = d.nome
on conflict do nothing;

-- Coloca os times novos nos cultos futuros que já existem
insert into culto_departamentos (culto_id, departamento_id, vagas)
select c.id, d.id, d.vagas_padrao
from cultos c cross join departamentos d
where c.inicio >= now() and c.tipo = 'culto' and d.vagas_padrao > 0
on conflict do nothing;

-- =====================================================================
-- (incluído depois) Cargo Administrador
-- =====================================================================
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

-- =====================================================================
-- (incluído depois) Notificações no celular
-- =====================================================================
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

-- =====================================================================
-- (incluído depois) Trocas de escala e desativar pessoa
-- =====================================================================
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

-- =====================================================================
-- (incluído depois) Convites por link
-- =====================================================================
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
