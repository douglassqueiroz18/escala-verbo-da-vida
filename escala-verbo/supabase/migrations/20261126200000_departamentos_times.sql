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
