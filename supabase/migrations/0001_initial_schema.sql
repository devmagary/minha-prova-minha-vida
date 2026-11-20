-- Minha Prova Minha Vida — Schema Inicial PostgreSQL 16 / Supabase
-- Aplicado automaticamente no Docker Compose local e nas migrations do Supabase.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- Schema privado para helpers SECURITY DEFINER
create schema if not exists private;

create table if not exists public.teacher_allowlist (
  email text primary key,
  display_name text not null default 'Professor',
  institution_default text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.teacher_settings (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text not null default 'Professor',
  institution_default text not null default '',
  department_default text not null default '',
  default_exam_language text not null default 'pt-BR' check (default_exam_language in ('pt-BR', 'en', 'es')),
  updated_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  short_code text not null unique,
  owner_email text not null default '',
  type text not null check (type in ('mc', 'tf', 'open')),
  language text not null default 'pt-BR' check (language in ('pt-BR', 'en', 'es')),
  level text not null default 'medio' check (level in ('fundamental', 'medio', 'tecnico', 'superior')),
  author text not null default 'Professor',
  year integer not null default 2026 check (year between 1900 and 2100),
  courses text[] not null default '{}',
  subjects text[] not null default '{}',
  stem_text text not null,
  stem_doc jsonb not null default '{"type":"doc","content":[]}'::jsonb,
  options jsonb not null default '[]'::jsonb,
  discursive_lines integer not null default 0 check (discursive_lines between 0 and 50),
  drawing_box_lines integer not null default 0 check (drawing_box_lines between 0 and 50),
  tf_scoring_default text not null default 'proportional' check (tf_scoring_default in ('proportional', 'all_or_nothing')),
  search_vector tsvector generated always as (
    to_tsvector(
      'portuguese',
      coalesce(short_code, '') || ' ' ||
      coalesce(author, '') || ' ' ||
      coalesce(stem_text, '')
    )
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists questions_search_vector_idx on public.questions using gin (search_vector);
create index if not exists questions_courses_gin_idx on public.questions using gin (courses);
create index if not exists questions_subjects_gin_idx on public.questions using gin (subjects);
create index if not exists questions_stem_trgm_idx on public.questions using gin (stem_text gin_trgm_ops);
create index if not exists questions_owner_created_idx on public.questions (owner_email, created_at desc);

create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null default '',
  name text not null,
  period text not null default '',
  institution text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists classes_owner_idx on public.classes (owner_email, created_at desc);

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  enrollment_code text not null,
  full_name text not null,
  lookup_pin text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (class_id, enrollment_code)
);

create index if not exists students_class_id_idx on public.students (class_id);
create index if not exists students_enrollment_idx on public.students (enrollment_code);

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null default '',
  title text not null,
  delivery_mode text not null default 'printed' check (delivery_mode in ('printed', 'online_v2')),
  grading_mode text not null default 'target_auto' check (grading_mode in ('target_auto', 'free_sum')),
  target_total_score numeric(6, 2) not null default 10.00 check (target_total_score >= 0),
  tf_scoring_mode text not null default 'proportional' check (tf_scoring_mode in ('proportional', 'all_or_nothing')),
  header_config jsonb not null default '{}'::jsonb,
  layout_config jsonb not null default '{}'::jsonb,
  release_level text not null default 'private' check (release_level in ('private', 'score_only', 'score_and_key', 'public_key')),
  release_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists exams_owner_created_idx on public.exams (owner_email, created_at desc);

create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references public.exams(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete restrict,
  position integer not null check (position >= 1),
  points numeric(6, 2) not null default 1.00 check (points >= 0),
  points_locked boolean not null default false,
  discursive_lines integer not null default 0 check (discursive_lines between 0 and 50),
  drawing_box_lines integer not null default 0 check (drawing_box_lines between 0 and 50),
  unique (exam_id, question_id)
);

create index if not exists exam_questions_exam_id_idx on public.exam_questions (exam_id, position);
create index if not exists exam_questions_question_id_idx on public.exam_questions (question_id);

create table if not exists public.print_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null default '',
  public_job_code text not null unique,
  exam_id uuid references public.exams(id) on delete set null,
  class_id uuid references public.classes(id) on delete set null,
  title text not null default 'Avaliação',
  is_answer_sheet_only boolean not null default false,
  randomization_mode text not null default 'questions_and_items' check (randomization_mode in ('none', 'items_only', 'questions_and_items', 'full')),
  tf_scoring_mode text not null default 'proportional' check (tf_scoring_mode in ('proportional', 'all_or_nothing')),
  total_variations integer not null default 1 check (total_variations >= 1),
  frozen_layout jsonb not null default '{}'::jsonb,
  frozen_answer_sheet_spec jsonb,
  release_level text not null default 'private' check (release_level in ('private', 'score_only', 'score_and_key', 'public_key')),
  release_at timestamptz,
  pdf_storage_path text,
  created_at timestamptz not null default now()
);

create index if not exists print_jobs_exam_id_idx on public.print_jobs (exam_id);
create index if not exists print_jobs_class_id_idx on public.print_jobs (class_id);
create index if not exists print_jobs_owner_created_idx on public.print_jobs (owner_email, created_at desc);

create table if not exists public.print_variations (
  id uuid primary key default gen_random_uuid(),
  print_job_id uuid not null references public.print_jobs(id) on delete cascade,
  variation_index integer not null check (variation_index >= 0),
  variation_code text not null unique,
  student_id uuid references public.students(id) on delete set null,
  question_order jsonb not null default '[]'::jsonb,
  answer_key jsonb not null default '[]'::jsonb,
  qr_hmac_signature text not null,
  unique (print_job_id, variation_index)
);

create index if not exists print_variations_print_job_id_idx on public.print_variations (print_job_id);
create index if not exists print_variations_student_id_idx on public.print_variations (student_id);

create table if not exists public.grading_submissions (
  id uuid primary key default gen_random_uuid(),
  owner_email text not null default '',
  variation_id uuid not null references public.print_variations(id) on delete cascade,
  student_id uuid references public.students(id) on delete set null,
  detected_answers jsonb not null default '[]'::jsonb,
  manual_overrides jsonb not null default '{}'::jsonb,
  objective_score numeric(6, 2) not null default 0.00,
  discursive_score numeric(6, 2) not null default 0.00,
  final_score numeric(6, 2) not null default 0.00,
  max_score numeric(6, 2) not null default 0.00,
  scan_image_path text,
  status text not null default 'confirmed' check (status in ('pending_review', 'confirmed')),
  graded_at timestamptz not null default now()
);

create index if not exists grading_submissions_variation_id_idx on public.grading_submissions (variation_id);
create index if not exists grading_submissions_student_id_idx on public.grading_submissions (student_id);

-- RPC controlada para consulta de resultados do aluno (4 níveis)
create or replace function public.get_controlled_student_result(
  p_variation_code text,
  p_enrollment_or_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_var record;
  v_sub record;
  v_student record;
  v_release_level text;
  v_release_at timestamptz;
  v_cred text;
begin
  select
    pv.id as variation_id,
    pv.variation_code,
    pv.student_id as nominal_student_id,
    pv.answer_key,
    pj.title as exam_title,
    coalesce(e.release_level, pj.release_level) as eff_release_level,
    coalesce(e.release_at, pj.release_at) as eff_release_at
  into v_var
  from public.print_variations pv
  join public.print_jobs pj on pj.id = pv.print_job_id
  left join public.exams e on e.id = pj.exam_id
  where lower(pv.variation_code) = lower(trim(p_variation_code))
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_release_level := v_var.eff_release_level;
  v_release_at := v_var.eff_release_at;

  if v_release_level = 'private' then
    return jsonb_build_object('status', 'blocked', 'reason', 'private');
  end if;

  if v_release_at is not null and v_release_at > now() then
    return jsonb_build_object(
      'status', 'blocked',
      'reason', 'scheduled_future',
      'releaseAt', v_release_at
    );
  end if;

  if v_release_level = 'public_key' then
    return jsonb_build_object(
      'status', 'ok',
      'releaseLevel', 'public_key',
      'examTitle', v_var.exam_title,
      'variationCode', v_var.variation_code,
      'answerKey', v_var.answer_key
    );
  end if;

  v_cred := trim(coalesce(p_enrollment_or_pin, ''));
  if v_cred = '' then
    return jsonb_build_object(
      'status', 'requires_credential',
      'releaseLevel', v_release_level
    );
  end if;

  select gs.*
  into v_sub
  from public.grading_submissions gs
  where gs.variation_id = v_var.variation_id
  order by gs.graded_at desc
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_graded_yet');
  end if;

  select st.*
  into v_student
  from public.students st
  where st.id = coalesce(v_sub.student_id, v_var.nominal_student_id)
    and (
      lower(st.enrollment_code) = lower(v_cred)
      or (st.lookup_pin is not null and lower(st.lookup_pin) = lower(v_cred))
    )
  limit 1;

  if not found then
    return jsonb_build_object('status', 'invalid_credential');
  end if;

  if v_release_level = 'score_only' then
    return jsonb_build_object(
      'status', 'ok',
      'releaseLevel', 'score_only',
      'examTitle', v_var.exam_title,
      'variationCode', v_var.variation_code,
      'studentName', v_student.full_name,
      'finalScore', v_sub.final_score,
      'maxScore', v_sub.max_score
    );
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'releaseLevel', 'score_and_key',
    'examTitle', v_var.exam_title,
    'variationCode', v_var.variation_code,
    'studentName', v_student.full_name,
    'finalScore', v_sub.final_score,
    'maxScore', v_sub.max_score,
    'objectiveScore', v_sub.objective_score,
    'discursiveScore', v_sub.discursive_score,
    'answerKey', v_var.answer_key,
    'detectedAnswers', v_sub.detected_answers,
    'scanImagePath', v_sub.scan_image_path
  );
end;
$$;
