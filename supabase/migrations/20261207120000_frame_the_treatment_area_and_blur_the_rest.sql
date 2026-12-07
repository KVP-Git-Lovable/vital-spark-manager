-- Everything the showcase needs to prepare a photograph, in one migration.
--
-- Supersedes 20261207090000, which was never applied; its two columns are
-- included here unchanged so there is one file to run, not two.
--
-- Backward-compatible with the CURRENTLY PUBLISHED build, which this reaches
-- the instant it is applied: nullable columns and one new table. The published
-- build reads only outcome = 'masked' from patient_photo_masks and has never
-- heard of patient_photo_frames, so none of this is visible to it.

-- 1. A clinician's word that there is nobody identifiable in a photograph.
--
-- Most of this clinic's "face" photographs are close crops of a forehead or a
-- cheek with no eyes and no lips in frame. photo-face-boxes answers "no_face"
-- on them, correctly, so no masked copy can ever be drawn - and the rule that
-- shows a face only as a masked copy then withholds them for ever. These two
-- columns are a clinician having looked at the photograph full size and said
-- there is nobody in it. The detector's own "no_face" is deliberately not
-- enough: if the model ever misses a real face, a person has to have missed
-- it too.
alter table public.patient_photo_masks
  add column if not exists confirmed_no_face_at timestamptz,
  -- The auth user id, with NO foreign key to staff: a second route between two
  -- tables is what makes an embed ambiguous, and this column is never embedded.
  add column if not exists confirmed_no_face_by uuid,
  -- Which recipe drew the copy in the bucket. The cover changed from flat
  -- black bars to a blur, and without this the old black ones would simply
  -- stay on screen for ever - the row exists, so nothing would redraw them.
  add column if not exists mask_recipe text;

comment on column public.patient_photo_masks.confirmed_no_face_at is
  'When a clinician confirmed, full size, that nobody is identifiable in this photograph. Null means not confirmed, and the photograph stays withheld.';
comment on column public.patient_photo_masks.confirmed_no_face_by is
  'The auth user who confirmed it. No FK by design - a second route between two tables is what makes an embed ambiguous.';
comment on column public.patient_photo_masks.mask_recipe is
  'Which drawing recipe produced masked_url. A row on an older recipe is redrawn. Null means the original flat-black bars.';

-- A staff session may write the confirmation columns and nothing else, so it
-- cannot repoint masked_url at an arbitrary address. Column-level grants do
-- what an RLS policy cannot. mask_recipe is written with the insert, never
-- updated, so it is not granted here.
revoke update on public.patient_photo_masks from authenticated;
grant update (confirmed_no_face_at, confirmed_no_face_by)
  on public.patient_photo_masks to authenticated;

drop policy if exists "Active staff can confirm there is no face" on public.patient_photo_masks;
create policy "Active staff can confirm there is no face"
  on public.patient_photo_masks
  for update
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

-- 2. Where the treatment area is in a photograph.
--
-- The records name the area in words - 'left cheek area', 'submental region
-- and neck' - and never in coordinates, so the showcase had no way to crop to
-- the thing the patient is meant to be looking at. photo-face-boxes now
-- returns a box for the named area and it is kept here.
--
-- Its own table rather than a column on patient_photos: a core clinical table
-- should not grow columns for a showcase feature, and a photograph may need a
-- frame whether or not it ever needs a mask.
create table if not exists public.patient_photo_frames (
  photo_id uuid primary key references public.patient_photos(id) on delete cascade,
  -- { "x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0 }, fractions of the image.
  box jsonb,
  confidence numeric,
  -- 'framed' when box is set, 'not_found' when the model could not see the
  -- area, 'failed' when the call did not come back. Recorded either way, so a
  -- photograph the model cannot place is not asked about on every page load.
  outcome text not null check (outcome in ('framed', 'not_found', 'failed')),
  reason text,
  model text,
  area text,
  created_at timestamptz not null default now(),
  constraint patient_photo_frames_confidence_check
    check (confidence is null or (confidence >= 0 and confidence <= 1))
);

comment on table public.patient_photo_frames is
  'Where the treatment area sits in a patient photograph, so the showcase can crop to it. One row per photograph, written once.';

alter table public.patient_photo_frames enable row level security;

-- Clinic data is staff-only at the database, so this table gets the same
-- RESTRICTIVE rule every other public table carries.
drop policy if exists signed_in_must_be_staff on public.patient_photo_frames;
create policy signed_in_must_be_staff
  on public.patient_photo_frames
  as restrictive
  for all
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can read patient_photo_frames" on public.patient_photo_frames;
create policy "Authenticated staff can read patient_photo_frames"
  on public.patient_photo_frames for select
  using ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can record patient_photo_frames" on public.patient_photo_frames;
create policy "Authenticated staff can record patient_photo_frames"
  on public.patient_photo_frames for insert
  with check ((select public.is_active_staff()));
