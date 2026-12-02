-- The Patient Recommendation panel, and the testimonials it shows.
--
-- The clinic asked a service's own record to answer three questions: how many
-- patients have had it, how much they improved, and how they rated it - plus a
-- showcase of five patients and a set of testimonials.
--
-- ── Why the improvement figure is a correlation and says so ──
--
-- No photograph in this clinic is linked to a treatment. Of 91,816 photos not
-- one carries a procedure id and only 6% carry an appointment, which is why
-- skin_progress measures BODY AREAS. So "improvement caused by this service"
-- cannot be computed from these records. What is computable is the improvement
-- of the patients who have had it, and the panel is worded that way and prints
-- how many patients it rests on. Nothing here stores a per-service figure,
-- because there is no honest one to store.
--
-- ── Why testimonials live on the patient ──
--
-- Entering one means somebody sat with the patient and took their words, their
-- picture and their video. That act is the consent event, and the app has no
-- other record of consent for using a patient's image - so this is the only
-- patient content shown anywhere as promotion, and it is entered on the
-- patient's own record rather than in a marketing screen.
--
-- Nothing below renames, drops or tightens anything that already exists, so
-- the CURRENTLY PUBLISHED build keeps working untouched.

-- ── The admin's two dials ──
--
-- Only a fifth of the clinic's feedback can be tied to a service, leaving 56
-- services with any rating and 13 with ten or more. An average over two
-- responses is noise; noise printed in a large typeface beside the words
-- "average feedback" is how a clinic quotes a number it cannot stand behind.
alter table public.feedback_settings
  add column if not exists recommend_min_responses integer not null default 5,
  add column if not exists recommend_min_rating numeric not null default 0;

comment on column public.feedback_settings.recommend_min_responses is
  'Fewest ratings before a service average is shown on the Patient Recommendation panel. Only 13 of 56 rated services have 10 or more, so this is the dial between "honest" and "shows something".';
comment on column public.feedback_settings.recommend_min_rating is
  'Only show the average when it is at or above this. 0 shows every average that clears the response count.';

-- ── Testimonials ──

create table if not exists public.patient_testimonials (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,

  -- Which service it is about, so the panel can show it. Null is a general
  -- testimonial about the clinic.
  service_id  uuid references public.services(id) on delete set null,

  -- Required, and enforced in the client too: a picture of a patient with no
  -- words attached is a photograph being used as advertising, which is the
  -- thing this table exists to avoid.
  statement   text not null,

  photo_url   text,
  video_url   text,

  -- Off until somebody turns it on. A testimonial is typed in one sitting and
  -- is often half-finished.
  is_published boolean not null default false,

  sort_order  integer not null default 0,
  recorded_by uuid,
  recorded_by_name text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.patient_testimonials is
  'Testimonials recorded with a patient, under their record. The act of entering one IS the consent event - somebody sat with the patient and took their words, picture and video - which is why this is the only patient content shown as promotion anywhere in the app.';
comment on column public.patient_testimonials.service_id is
  'Which service it is about, so the Patient Recommendation panel can show it. Null means a general testimonial about the clinic.';
comment on column public.patient_testimonials.is_published is
  'Off until somebody turns it on. A testimonial is typed in one sitting and may be half-finished; nothing is shown until it is deliberately released.';

create index if not exists patient_testimonials_patient_idx
  on public.patient_testimonials (patient_id, created_at desc);
create index if not exists patient_testimonials_service_idx
  on public.patient_testimonials (service_id, sort_order)
  where is_published and service_id is not null;

alter table public.patient_testimonials enable row level security;

-- Clinic data is staff-only at the database, and a new table gets the same
-- restrictive gate as every other one.
drop policy if exists signed_in_must_be_staff on public.patient_testimonials;
create policy signed_in_must_be_staff on public.patient_testimonials
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

-- ...and its own policies ask the same question rather than USING (true).
drop policy if exists "Authenticated staff can read patient_testimonials" on public.patient_testimonials;
create policy "Authenticated staff can read patient_testimonials" on public.patient_testimonials
  for select to authenticated using ((select public.is_active_staff()));

-- Unlike skin_progress, these rows are WRITTEN by people: reception collects a
-- testimonial as readily as a doctor does, so any active staff member may
-- record and edit one.
drop policy if exists "Authenticated staff can write patient_testimonials" on public.patient_testimonials;
create policy "Authenticated staff can write patient_testimonials" on public.patient_testimonials
  for insert to authenticated with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can edit patient_testimonials" on public.patient_testimonials;
create policy "Authenticated staff can edit patient_testimonials" on public.patient_testimonials
  for update to authenticated
  using ((select public.is_active_staff())) with check ((select public.is_active_staff()));

-- Deleting is an admin's, because a testimonial is a record of something a
-- patient said and there is no Trash entry for one.
drop policy if exists "Admins can delete patient_testimonials" on public.patient_testimonials;
create policy "Admins can delete patient_testimonials" on public.patient_testimonials
  for delete to authenticated
  using ((select public.is_active_staff()) and (select public.is_admin_user()));

-- A visitor gets nothing. These are patients' words and faces.
revoke all on public.patient_testimonials from anon;
grant select, insert, update, delete on public.patient_testimonials to authenticated;
