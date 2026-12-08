-- 0004_admin_and_email_exceptions.sql
-- Controle de excecoes de e-mail para acesso institucional (fora de @enova.educacao.ba.gov.br)
-- Gerenciado exclusivamente pelo perfil ADM (ADMIN_EMAILS).

create table if not exists public.allowed_teacher_exceptions (
  email text primary key check (email = lower(trim(email)) and position('@' in email) > 1),
  note text not null default '',
  added_by text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists allowed_teacher_exceptions_created_idx
  on public.allowed_teacher_exceptions (created_at desc);

alter table public.allowed_teacher_exceptions enable row level security;

-- Nenhuma policy aberta ao anon/authenticated: acesso exclusivo server-side via Postgres/service_role no painel /admin.
