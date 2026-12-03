-- A knowledge article in the language the patient actually reads.
--
-- The clinic is in Mangaluru. Its patients read Kannada, Malayalam and Hindi
-- at least as often as English, and the patient version of an article - the
-- one written to be handed straight over - has only ever existed in English.
--
-- ── Why a table and not four more columns on knowledge_articles ──
--
-- knowledge_articles carries two triggers: knowledge_article_guard, which
-- increments `revision` on every update, and knowledge_article_snapshot, which
-- files the whole row into knowledge_article_revisions afterwards. Writing a
-- machine translation onto the article row would therefore bump the revision
-- and file a snapshot every time one was generated - a review history full of
-- edits no doctor ever made. service_videos exists for exactly this reason
-- (20261201160000_youtube_videos_for_a_service.sql), and so does this.
--
-- ── Nothing unapproved reaches a patient ──
--
-- A translation starts as a draft. The SELECT policy below lets ordinary
-- knowledge staff see ONLY approved rows, so the dropdown on the patient-facing
-- page cannot offer an unreviewed one even by mistake; doctors and admins, who
-- are the people reviewing it, see drafts too. That is the same shape as
-- knowledge_read on the article itself.
--
-- ── Backward compatible on purpose ──
--
-- A new table only. The published build at clinic.quickapp.ai never selects it,
-- so applying this migration changes nothing for the build that is live right
-- now, which is the rule for any schema change here.

create table if not exists public.knowledge_article_translations (
  id uuid primary key default gen_random_uuid(),
  article_id uuid not null references public.knowledge_articles(id) on delete cascade,
  -- English is the article itself, not a translation of it, so it is not here.
  language text not null check (language in ('kn', 'ml', 'hi')),
  title text not null default '',
  patient_summary text not null default '',
  patient_facts jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  -- Which English revision this was made from. When the article moves past it,
  -- staff are told the translation is behind - but the patient keeps getting
  -- the approved text, because a stale reviewed translation is safer than a
  -- fresh unreviewed one.
  source_revision integer,
  model text,
  approved_by uuid,
  approved_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One row per article per language: a second translation into Kannada is an
  -- edit of the first, not a rival to it.
  unique (article_id, language)
);

create index if not exists knowledge_article_translations_article_idx
  on public.knowledge_article_translations (article_id);

alter table public.knowledge_article_translations enable row level security;

-- Clinic data is staff-only at the database, and a new table gets the same
-- restrictive floor as every other one rather than relying on its own policies.
drop policy if exists signed_in_must_be_staff on public.knowledge_article_translations;
create policy signed_in_must_be_staff
  on public.knowledge_article_translations
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists knowledge_translations_read on public.knowledge_article_translations;
create policy knowledge_translations_read
  on public.knowledge_article_translations
  for select to authenticated
  using (
    (select public.can_manage_knowledge())
    or ((select public.is_knowledge_staff()) and status = 'approved')
  );

drop policy if exists knowledge_translations_write on public.knowledge_article_translations;
create policy knowledge_translations_write
  on public.knowledge_article_translations
  for all to authenticated
  using ((select public.can_manage_knowledge()))
  with check ((select public.can_manage_knowledge()));

-- anon gets nothing: no policy, and the restrictive floor above would refuse
-- it anyway.
