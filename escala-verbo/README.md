# Escala · Verbo da Vida Três Lagoas

Plataforma de escalas de voluntários para os cultos e eventos.
Feita com **Angular 22** + **Supabase** (banco, login e segurança) e publicada na **Vercel**, tudo nos planos gratuitos.

## O que o sistema faz

| Quem | O que vê e faz |
|---|---|
| **Voluntário** | Vê a programação e as próprias escalas, confirma presença ou avisa que não pode, informa dias em que não pode servir. |
| **Coordenador** | Tudo do voluntário + monta a escala **do seu departamento** e cuida da equipe (pessoas e funções). |
| **Líder** | Monta escala dos departamentos que lidera, cadastra cultos e eventos, cria departamentos. |
| **Supervisor** | Monta escala dos departamentos dos líderes que respondem a ele, administra departamentos. |
| **Pastor** | Acesso total. |
| **Secretaria** | Apoio administrativo: cadastra cultos, eventos, departamentos e define cargos. |

**Regra principal:** uma pessoa não serve em dois departamentos no mesmo culto. Ela também não pode ser escalada em dois cultos/eventos com horários que se sobrepõem.
Essa regra está **no banco de dados**, então nem uma tentativa por fora da tela consegue burlar.

---

## 1. Criar o banco no Supabase (5 min)

1. Crie uma conta em <https://supabase.com> e clique em **New project**.
   Região sugerida: **South America (São Paulo)**. Guarde a senha do banco.
2. No menu lateral, abra **SQL Editor > New query**.
3. Copie todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql), cole e clique em **Run**.
   Isso cria as tabelas, as regras de segurança, os departamentos e os cultos fixos dos próximos 3 meses (quinta 20h, domingo 10h e 19h).
4. Abra **Project Settings > API Keys** e copie:
   - a **Project URL** (`https://xxxx.supabase.co`);
   - a chave **publishable** (`sb_publishable_...`). Em projetos antigos ela aparece como **anon public**.
5. Cole os dois em [`src/environments/environment.ts`](src/environments/environment.ts).

> Nunca coloque no código a chave **secret** / **service_role**.

### Login
- **E-mail e senha:** já funciona. Em **Authentication > Sign In / Providers > Email** você escolhe se exige confirmação por e-mail.
  O e-mail gratuito do Supabase envia poucas mensagens por hora. Se muita gente for criar conta no mesmo dia, desligue a confirmação ou configure um SMTP gratuito em **Authentication > Emails > SMTP**.
- **Google (opcional):** em **Authentication > Sign In / Providers > Google**, siga o passo a passo do próprio Supabase para criar o "OAuth client" no Google Cloud. É gratuito.
- Em **Authentication > URL Configuration**:
  - **Site URL:** o endereço da Vercel (ex.: `https://escala-verbo.vercel.app`);
  - **Redirect URLs:** adicione `http://localhost:4200/**` e `https://escala-verbo.vercel.app/**`.

---

## 2. Rodar no seu computador

Requisitos: [Node.js 22 LTS ou mais novo](https://nodejs.org).

```bash
npm install
npm start
```

Abra <http://localhost:4200>, clique em **Criar conta** e cadastre-se.

### Virar Pastor (só uma vez)
Toda conta nova entra como **Voluntário**. Para liberar a gestão para você, rode no **SQL Editor**, trocando o e-mail:

```sql
update membros set cargo = 'pastor' where email = 'seu@email.com';
```

Atualize a página. A partir daí os cargos das outras pessoas são definidos dentro do sistema, em **Pessoas e cargos**.

---

## 3. Publicar na Vercel (grátis)

1. Suba a pasta para um repositório no GitHub:
   ```bash
   git init
   git add .
   git commit -m "Escala Verbo da Vida"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/escala-verbo.git
   git push -u origin main
   ```
2. Em <https://vercel.com>, clique em **Add New > Project**, escolha o repositório e clique em **Deploy**.
   O arquivo `vercel.json` já diz como compilar e faz as rotas do Angular funcionarem ao atualizar a página.
3. Copie o endereço gerado e cadastre-o no Supabase em **Authentication > URL Configuration** (passo 1).

Cada `git push` publica uma nova versão automaticamente.

---

## 4. Primeiros passos dentro do sistema

1. **Pessoas e cargos:** peça para todos criarem conta. Depois defina cargos (coordenador, líder, supervisor, secretaria) e "responde a".
2. **Departamentos:** escolha o coordenador e o líder de cada um, as vagas por culto e as funções.
   Quando o Pastor ou a Secretaria escolhe como coordenador alguém que está como Voluntário, o cargo já vira Coordenador.
3. **Minha equipe:** cada coordenador adiciona as pessoas da sua equipe.
4. **Eventos:** cadastre eventos especiais. Use o botão **Gerar cultos fixos** para criar os cultos dos próximos 60 dias.
5. **Montar escala:** o coordenador escolhe o culto, clica em **+ Adicionar voluntário**, escolhe a função e a pessoa.
   Quem já está em outro departamento no mesmo horário aparece em vermelho e não pode ser escolhido.
   **Avisar equipe no WhatsApp** monta a mensagem com a escala e abre o WhatsApp para você enviar ao grupo.
6. **Voluntários** confirmam presença em **Início** ou **Minhas escalas**.

---

## Ajustes comuns

**Liberar o Supervisor para cadastrar eventos:** no SQL Editor, rode:
```sql
create or replace function public.pode_cadastrar_evento()
returns boolean language sql stable security definer set search_path = public as $$
  select tem_cargo('lider','supervisor','pastor','secretaria')
$$;
```
E em `src/app/core/auth.service.ts`, acrescente `'supervisor'` em `podeCadastrarEvento`.

**Mudar horários dos cultos fixos:** edite a função `gerar_cultos_padrao` em `supabase/schema.sql` e rode o arquivo de novo. Pode rodar quantas vezes quiser, ele não duplica nada.

**Plano gratuito do Supabase:** o projeto é pausado depois de 7 dias sem nenhum acesso. Se acontecer, entre no painel e clique em **Restore**. Com uso semanal isso não acontece.

---

## Estrutura do código

```
supabase/schema.sql          banco: tabelas, regra de conflito, permissões, dados iniciais
src/environments/            URL e chave do Supabase
src/styles.scss              cores e componentes visuais (mesmo visual do Figma)
src/app/core/                login, permissões, acesso ao banco, datas (fuso de MS)
src/app/layout/shell.*       menu lateral (desktop) e abas (celular)
src/app/pages/
  login/                     entrar, criar conta, esqueci a senha
  inicio/                    próxima escala, resumo e programação da semana
  programacao/               calendário do mês e cobertura por departamento
  minhas-escalas/            escalas + dias que não posso servir
  montar-escala/             tela do coordenador, com bloqueio de conflito
  eventos/                   lista e cadastro de cultos/eventos
  departamentos/             departamentos (gestão) e "Minha equipe" (coordenação)
  pessoas/                   cargos, hierarquia e quem pode fazer o quê
```
