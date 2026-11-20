-- Minha Prova Minha Vida — Supabase Auth Allowlist, RLS e Buckets Storage
-- Aplicar no Supabase Cloud / CLI após a migration 0001.

insert into public.teacher_allowlist (email, display_name)
values ('dev.magary@gmail.com', 'Thauan Silva')
on conflict (email) do nothing;

create or replace function private.is_allowed_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_allowlist a
    where lower(a.email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
  );
$$;

revoke execute on function private.is_allowed_teacher() from public, anon;

-- Habilitar e forçar RLS em todas as tabelas do painel
alter table public.teacher_allowlist enable row level security;
alter table public.teacher_settings enable row level security;
alter table public.questions enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.exams enable row level security;
alter table public.exam_questions enable row level security;
alter table public.print_jobs enable row level security;
alter table public.print_variations enable row level security;
alter table public.grading_submissions enable row level security;

create policy teacher_allowlist_select on public.teacher_allowlist
  for select to authenticated using ((select private.is_allowed_teacher()));

create policy teacher_settings_all on public.teacher_settings
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy questions_all on public.questions
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy classes_all on public.classes
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy students_all on public.students
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy exams_all on public.exams
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy exam_questions_all on public.exam_questions
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy print_jobs_all on public.print_jobs
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy print_variations_all on public.print_variations
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

create policy grading_submissions_all on public.grading_submissions
  for all to authenticated
  using ((select private.is_allowed_teacher()))
  with check ((select private.is_allowed_teacher()));

-- Permitir que visitantes anonimos consultem apenas a RPC controlada de resultados
revoke all on function public.get_controlled_student_result(text, text) from public;
grant execute on function public.get_controlled_student_result(text, text) to anon, authenticated;

-- Buckets privados de Storage (quando schema storage existe no Supabase)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public)
    values
      ('question-images', 'question-images', false),
      ('omr-scans', 'omr-scans', false),
      ('exam-pdfs', 'exam-pdfs', false)
    on conflict (id) do nothing;
  end if;
end $$;
