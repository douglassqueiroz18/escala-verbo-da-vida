-- Novo cargo: Administrador (quem cuida do sistema, fora da hierarquia da igreja).
-- Fica sozinho neste arquivo porque o Postgres exige que o valor novo
-- seja gravado antes de ser usado nas funções (próxima migração).
alter type cargo add value if not exists 'administrador';
