-- Minha Prova Minha Vida — Multi-Professor RLS (owner_email), PIN por Variacao, Grupos e Cotas

alter table public.print_variations
  add column if not exists variation_pin text;

create table if not exists public.teacher_profiles (
  email text primary key,
  display_name text not null default 'Professor',
  is_verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.usage_quotas (
  owner_email text not null,
  window_key text not null,
  pdf_count integer not null default 0,
  omr_count integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (owner_email, window_key)
);

create table if not exists public.exam_groups (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null unique references public.exams(id) on delete cascade,
  owner_email text not null,
  invite_code text not null unique,
  share_questions_visible boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.exam_group_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.exam_groups(id) on delete cascade,
  member_email text not null,
  role text not null default 'collaborator',
  joined_at timestamptz not null default now(),
  unique (group_id, member_email)
);

create index if not exists exam_groups_owner_idx on public.exam_groups (owner_email);
create index if not exists exam_group_members_email_idx on public.exam_group_members (member_email);

alter table public.teacher_profiles enable row level security;
alter table public.usage_quotas enable row level security;
alter table public.exam_groups enable row level security;
alter table public.exam_group_members enable row level security;

create or replace function private.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(coalesce((select auth.jwt() ->> 'email'), ''));
$$;

revoke execute on function private.current_user_email() from public, anon;

-- Remover policies globais da v1
drop policy if exists teacher_settings_all on public.teacher_settings;
drop policy if exists questions_all on public.questions;
drop policy if exists classes_all on public.classes;
drop policy if exists students_all on public.students;
drop policy if exists exams_all on public.exams;
drop policy if exists exam_questions_all on public.exam_questions;
drop policy if exists print_jobs_all on public.print_jobs;
drop policy if exists print_variations_all on public.print_variations;
drop policy if exists grading_submissions_all on public.grading_submissions;

-- Policies estritas por owner_email (+ grupos compartilhados com privacidade padrao)
create policy teacher_profiles_own on public.teacher_profiles
  for all to authenticated
  using (lower(email) = (select private.current_user_email()))
  with check (lower(email) = (select private.current_user_email()));

create policy teacher_settings_own on public.teacher_settings
  for all to authenticated
  using (lower(email) = (select private.current_user_email()))
  with check (lower(email) = (select private.current_user_email()));

create policy usage_quotas_own on public.usage_quotas
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy questions_own_or_shared on public.questions
  for select to authenticated
  using (
    lower(owner_email) = (select private.current_user_email())
    or exists (
      select 1
      from public.exam_questions eq
      join public.exam_groups eg on eg.exam_id = eq.exam_id
      join public.exam_group_members egm on egm.group_id = eg.id
      where eq.question_id = public.questions.id
        and eg.share_questions_visible = true
        and lower(egm.member_email) = (select private.current_user_email())
    )
  );

create policy questions_write_own on public.questions
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy classes_own on public.classes
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy students_own on public.students
  for all to authenticated
  using (
    exists (
      select 1 from public.classes c
      where c.id = public.students.class_id
        and lower(c.owner_email) = (select private.current_user_email())
    )
  )
  with check (
    exists (
      select 1 from public.classes c
      where c.id = public.students.class_id
        and lower(c.owner_email) = (select private.current_user_email())
    )
  );

create policy exams_own_or_group_read on public.exams
  for select to authenticated
  using (
    lower(owner_email) = (select private.current_user_email())
    or exists (
      select 1 from public.exam_groups eg
      join public.exam_group_members egm on egm.group_id = eg.id
      where eg.exam_id = public.exams.id
        and lower(egm.member_email) = (select private.current_user_email())
    )
  );

create policy exams_write_own on public.exams
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy exam_questions_group_read on public.exam_questions
  for select to authenticated
  using (
    exists (
      select 1
      from public.exam_groups eg
      join public.exam_group_members egm on egm.group_id = eg.id
      where eg.exam_id = public.exam_questions.exam_id
        and lower(egm.member_email) = (select private.current_user_email())
    )
  );

create policy exam_questions_own on public.exam_questions
  for all to authenticated
  using (
    exists (
      select 1 from public.exams e
      where e.id = public.exam_questions.exam_id
        and lower(e.owner_email) = (select private.current_user_email())
    )
  )
  with check (
    exists (
      select 1 from public.exams e
      where e.id = public.exam_questions.exam_id
        and lower(e.owner_email) = (select private.current_user_email())
    )
  );

create policy print_jobs_own on public.print_jobs
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy print_variations_own on public.print_variations
  for all to authenticated
  using (
    exists (
      select 1 from public.print_jobs pj
      where pj.id = public.print_variations.print_job_id
        and lower(pj.owner_email) = (select private.current_user_email())
    )
  )
  with check (
    exists (
      select 1 from public.print_jobs pj
      where pj.id = public.print_variations.print_job_id
        and lower(pj.owner_email) = (select private.current_user_email())
    )
  );

create policy grading_submissions_own on public.grading_submissions
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy exam_groups_own_or_member on public.exam_groups
  for select to authenticated
  using (
    lower(owner_email) = (select private.current_user_email())
    or exists (
      select 1 from public.exam_group_members m
      where m.group_id = public.exam_groups.id
        and lower(m.member_email) = (select private.current_user_email())
    )
  );

create policy exam_groups_write_own on public.exam_groups
  for all to authenticated
  using (lower(owner_email) = (select private.current_user_email()))
  with check (lower(owner_email) = (select private.current_user_email()));

create policy exam_group_members_rw on public.exam_group_members
  for all to authenticated
  using (
    lower(member_email) = (select private.current_user_email())
    or exists (
      select 1 from public.exam_groups g
      where g.id = public.exam_group_members.group_id
        and lower(g.owner_email) = (select private.current_user_email())
    )
  )
  with check (
    lower(member_email) = (select private.current_user_email())
    or exists (
      select 1 from public.exam_groups g
      where g.id = public.exam_group_members.group_id
        and lower(g.owner_email) = (select private.current_user_email())
    )
  );

-- Atualiza RPC publica para aceitar variation_pin aleatorio por prova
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
  v_pin_matched boolean := false;
begin
  select
    pv.id as variation_id,
    pv.variation_code,
    pv.variation_pin,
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

  v_pin_matched := (v_var.variation_pin is not null and lower(v_var.variation_pin) = lower(v_cred));

  select st.*
  into v_student
  from public.students st
  where st.id = coalesce(v_sub.student_id, v_var.nominal_student_id)
  limit 1;

  if not v_pin_matched then
    if v_student.id is null or not (
      lower(v_student.enrollment_code) = lower(v_cred)
      or (v_student.lookup_pin is not null and lower(v_student.lookup_pin) = lower(v_cred))
    ) then
      return jsonb_build_object('status', 'invalid_credential');
    end if;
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
