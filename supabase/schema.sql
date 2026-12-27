-- Lavender — Criar Ficha · esquema Supabase
-- Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).
-- Modelo de segurança: RLS ligado e SEM políticas para anon/authenticated.
-- Todo acesso passa pelo servidor do site (Next.js) com a service role,
-- que valida sessão, dono da ficha e administrador antes de cada operação.
-- Assim, nenhuma ficha vaza pelo navegador e segredos nunca vão ao cliente.

create extension if not exists pgcrypto;

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  username text not null unique,
  password_hash text not null,
  approved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_config (
  id int primary key check (id = 1),
  password_hash text,
  updated_at timestamptz not null default now()
);
insert into public.admin_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.admin_sessions (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sheets (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null unique references public.accounts(id) on delete cascade,
  official jsonb,
  pending jsonb,
  status text not null default 'rascunho'
    check (status in ('rascunho','aguardando_aceite','aceita','recusada')),
  short_code text unique,
  version int not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid references public.sheets(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  kind text not null,
  snapshot jsonb,
  short_code text,
  created_at timestamptz not null default now()
);

create table if not exists public.unlock_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  used_by uuid references public.accounts(id) on delete set null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.presence (
  id text primary key,
  label text not null,
  last_seen timestamptz not null default now()
);

alter table public.accounts enable row level security;
alter table public.sessions enable row level security;
alter table public.admin_config enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.sheets enable row level security;
alter table public.submissions enable row level security;
alter table public.unlock_codes enable row level security;
alter table public.presence enable row level security;

-- Realtime: o site usa broadcast leve (só um "ping", sem dados da ficha)
-- + polling curto de reserva. Nenhuma tabela precisa ser exposta.
