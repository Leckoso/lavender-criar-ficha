# Lavender — Criar Ficha (GitHub + Supabase)

Site completo do RPG **Lavender — Cinco Portões, Um Pacto**: criação de personagem em 8 passos,
ficha viva (inventário, habilidades, carteira), conta com código de liberação, envio ao Mestre
e área do administrador com **Aceite** em tempo real. Regras v2.1.

Você controla tudo: o código fica no seu GitHub, os dados no seu Supabase e o site publicado
na Vercel. Nenhum segredo vai dentro do código — só em variáveis de ambiente.

## O que tem aqui

- `app/` — site (Next.js) e servidor (`app/api/rpc`)
- `data/catalogs.json` — catálogos dos livros: 15 raças, 30 classes, 72 perícias,
  39 vocações, 306 magias, 224 técnicas, guardiões do pacto e Doze Opostos
- `supabase/schema.sql` — banco de dados completo (rode uma vez no Supabase)
- `.env.example` — lista das variáveis de ambiente (sem valores reais)

## Passo 1 — Criar o projeto no Supabase

1. Entre em [supabase.com](https://supabase.com), crie conta e clique em **New project**.
   Escolha nome (ex.: `lavender`), senha do banco e região próxima (ex.: São Paulo).
2. No menu lateral, abra **SQL Editor**, clique em **New query**, cole **todo** o conteúdo
   de `supabase/schema.sql` e clique em **Run**. Deve aparecer "Success".
3. Vá em **Project Settings → API** e copie três coisas:
   - **Project URL**
   - **anon public** key
   - **service_role** key (secreta! nunca compartilhe nem suba para o GitHub)

## Passo 2 — Subir o código para o GitHub

1. Entre em [github.com](https://github.com), clique em **New repository**, nome
   `lavender-criar-ficha`, deixe **Private** ou **Public** (tanto faz, não há segredo no código).
2. Na página do repositório vazio, clique em **uploading an existing file** e arraste
   **o conteúdo desta pasta** (não a pasta `node_modules`, se existir — ela não é necessária).
   Confirme com **Commit changes**.
   - Alternativa para quem usa terminal: `git init`, `git add .`, `git commit -m "Lavender"`,
     `git remote add origin <url-do-repo>`, `git push -u origin main`.

## Passo 3 — Publicar na Vercel

1. Entre em [vercel.com](https://vercel.com) com sua conta do GitHub e clique em
   **Add New → Project**. Importe o repositório `lavender-criar-ficha`.
2. Antes de clicar em Deploy, abra **Environment Variables** e cadastre:

   | Nome | Valor |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Project URL do Supabase |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | chave anon public |
   | `SUPABASE_SERVICE_ROLE_KEY` | chave service_role (secreta) |
   | `UNIVERSAL_UNLOCK_CODE` | código universal que libera conta na hora (passe só para pessoas seletas) |
   | `ADMIN_SETUP_CODE` | código secreto seu, de uso único, para definir a senha do administrador |
   | `SESSION_SECRET` | uma frase longa e aleatória qualquer |

3. Clique em **Deploy**. Em ~1 minuto a Vercel mostra o link público do site
   (ex.: `lavender-criar-ficha.vercel.app`). Esse é o link dos jogadores —
   funciona para qualquer pessoa, sem precisar de Muse.

## Passo 4 — Primeiro acesso do Mestre (importante)

1. Abra o link público publicado e entre na aba **★ Administrador**
   (pelo mesmo link dos jogadores — é lá que as fichas chegam).
2. Digite o **código de posse** (`ADMIN_SETUP_CODE`) e defina sua **senha de administrador**.
   Depois disso o código de posse não serve mais, e visitante nenhum vira admin.
3. Pronto: pedidos de acesso, fichas aguardando **Aceite**, edição como Mestre e
   geração de códigos de liberação ficam nessa aba, atualizando em tempo real.

## Como os jogadores usam

1. Abrem o link, criam conta em **Minha conta**.
2. Quem tiver o código universal libera a conta na hora; os demais aguardam você
   liberar na aba Administrador.
3. Montam a ficha (60 prata iniciais para todos), alteram quando quiserem —
   cada alteração fica **aguardando seu Aceite** — e enviam pelo código curto
   `FICHA-XXXXXX` ou WhatsApp.

## Atualizar o site depois

1. Edite os arquivos (aqui ou direto no GitHub) e faça commit/push.
2. A Vercel republica sozinha a cada push na branch principal.
3. Se um dia mudar o banco, rode o SQL novo no SQL Editor do Supabase.
   Nunca apague tabelas com fichas sem fazer backup (Supabase → Database → Backups).

## Segurança (resumo)

- Banco com RLS ligado e sem acesso direto pelo navegador: tudo passa pelo servidor,
  que confere sessão, dono da ficha e administrador antes de cada operação.
- Senhas guardadas com hash (scrypt), sessões em cookie protegido.
- Segredos só nas variáveis de ambiente da Vercel. Se vazar o código universal,
  troque a variável e faça redeploy. Se vazar a service_role, gere outra no Supabase.

## Rodar no seu computador (opcional)

```bash
npm install
cp .env.example .env   # preencha com suas chaves
npm run dev            # http://localhost:3000
```

## Limites honestos

- Tempo real por pulso de 2 segundos (atualização aparece em até ~2–3s), com
  indicador "Ao vivo" e presença. Simples e suficiente para a mesa.
- Plano gratuito do Supabase pode pausar o projeto após dias sem uso;
  basta abrir o painel e retomar. Para campanha ativa, uso normal mantém acordado.
