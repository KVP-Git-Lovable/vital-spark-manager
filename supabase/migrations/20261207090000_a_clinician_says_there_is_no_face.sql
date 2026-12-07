-- A clinician's word that there is nobody identifiable in a photograph.
--
-- Most of this clinic's "face" photographs are close crops of a forehead or a
-- cheek with no eyes and no lips in frame. photo-face-boxes answers "no_face"
-- on them, correctly, so no masked derivative can ever be drawn - and the
-- disclosure rule, which shows a face only as a derivative, then withholds
-- them for ever. Four of the five patients on the service showcase had no
-- photograph at all for exactly this reason.
--
-- These two columns are a clinician having looked at the photograph full size
-- and said there is nobody identifiable in it. The detector's own "no_face" is
-- deliberately NOT enough: if the model ever misses a real face, a person has
-- to have missed it too.
--
-- Backward-compatible with the CURRENTLY PUBLISHED build, which this migration
-- reaches the instant it is applied: two nullable columns, nothing renamed or
-- dropped, no NOT NULL without a default. That build reads only
-- outcome = 'masked', so it cannot see these columns, and it never updates
-- this table, so the revoke below costs it nothing.
alter table public.patient_photo_masks
  add column if not exists confirmed_no_face_at timestamptz,
  -- The auth user id, with NO foreign key to staff: a second route between two
  -- tables is what makes an embed ambiguous, and this column is never embedded.
  add column if not exists confirmed_no_face_by uuid;

comment on column public.patient_photo_masks.confirmed_no_face_at is
  'When a clinician confirmed, full size, that nobody is identifiable in this photograph. Null means not confirmed, and the photograph stays withheld.';
comment on column public.patient_photo_masks.confirmed_no_face_by is
  'The auth user who confirmed it. No FK by design - see the migration that added it.';

-- A staff session may write the two confirmation columns and nothing else, so
-- it cannot repoint masked_url at an arbitrary address. Column-level grants do
-- what an RLS policy cannot.
revoke update on public.patient_photo_masks from authenticated;
grant update (confirmed_no_face_at, confirmed_no_face_by)
  on public.patient_photo_masks to authenticated;

drop policy if exists "Active staff can confirm there is no face" on public.patient_photo_masks;
create policy "Active staff can confirm there is no face"
  on public.patient_photo_masks
  for update
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));
