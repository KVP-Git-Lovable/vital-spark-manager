-- Eye and mouth masks, burned into a copy of a patient photograph.
--
-- The patient-facing service view shows a face only as a copy with the eyes
-- and mouth filled in, never the original. Before this, every face was
-- withheld and the card fell back to initials, because the rule was already in
-- place (src/lib/photoDisclosure.ts) and no copy existed to satisfy it.
--
-- ── Why the outcome is recorded even when nothing was masked ──
--
-- Many of these photographs are close-ups of a cheek, a scalp, a hand or an
-- underarm with no face in them at all, and a model asked to find eyes in one
-- will sometimes invent them. So a reply is refused unless it vouches for
-- itself: both features named, coordinates that are real fractions of the
-- image, and confidence above a bar.
--
-- A refusal has to be WRITTEN DOWN. Without a row, a photograph with no face
-- in it would be sent to the model on every page load for ever, at a call
-- each time. The photograph stays withheld in every case - only 'masked' is
-- ever shown, and only through masked_url.
--
-- ── What this does not fix ──
--
-- A burned mask closes the hole where the unmasked original sat one click away
-- in the page source. It does not make the photo library private: the
-- patient-photos bucket is still publicly readable by anyone holding a URL,
-- and there is still no record of a patient consenting to their picture being
-- used this way. Both remain separate, and the bucket cannot be changed
-- without a publish, because photo_url holds public URLs the live app renders
-- directly.
--
-- Nothing below renames, drops or tightens anything that already exists, so
-- the CURRENTLY PUBLISHED build keeps working untouched.

create table if not exists public.patient_photo_masks (
  -- One per photograph, not per attempt: a second row would mean two answers
  -- about the same picture and no way to say which is in force.
  photo_id    uuid primary key references public.patient_photos(id) on delete cascade,

  -- Set only when a copy was actually written. Null on every refusal.
  masked_url  text,

  confidence  numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),

  outcome     text not null check (outcome in ('masked','no_face','unsure','failed')),
  reason      text,
  model       text,
  created_at  timestamptz not null default now()
);

comment on table public.patient_photo_masks is
  'Eye and mouth masks burned into a copy of a patient photograph, for the patient-facing service view. One row per photo, recording the outcome even when no mask was produced - so a photo that could not be masked is not retried on every page load, and is never shown.';
comment on column public.patient_photo_masks.outcome is
  'masked = a derivative exists; no_face = the model found none; unsure = below the confidence bar; failed = the attempt errored. Only "masked" is ever shown, and only via masked_url.';

alter table public.patient_photo_masks enable row level security;

-- Clinic data is staff-only at the database, and a new table gets the same
-- restrictive gate as every other one.
drop policy if exists signed_in_must_be_staff on public.patient_photo_masks;
create policy signed_in_must_be_staff on public.patient_photo_masks
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can read patient_photo_masks" on public.patient_photo_masks;
create policy "Authenticated staff can read patient_photo_masks" on public.patient_photo_masks
  for select to authenticated using ((select public.is_active_staff()));

-- The browser draws the mask - only it has a canvas - so it records the
-- outcome too. Insert only: a mask is the record of one attempt, and an
-- outcome that could be edited afterwards would be no record at all.
drop policy if exists "Authenticated staff can record patient_photo_masks" on public.patient_photo_masks;
create policy "Authenticated staff can record patient_photo_masks" on public.patient_photo_masks
  for insert to authenticated with check ((select public.is_active_staff()));

-- A visitor gets nothing, as with every other clinical table.
revoke all on public.patient_photo_masks from anon, authenticated;
grant select, insert on public.patient_photo_masks to authenticated;
