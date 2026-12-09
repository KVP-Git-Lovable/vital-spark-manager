-- The preparation pass redraws an existing mask row, so INSERT alone is not
-- enough: ON CONFLICT DO UPDATE needs UPDATE privilege on every result column.
-- The active-staff UPDATE policy and restrictive staff gate remain unchanged.
grant select, insert on public.patient_photo_masks to authenticated;
grant update (mask_recipe, masked_url, confidence, outcome, reason, model)
  on public.patient_photo_masks to authenticated;

-- The framing table's policies were applied by the preceding migration; these
-- are the Data API privileges those policies need in order to be reachable.
grant select, insert on public.patient_photo_frames to authenticated;

-- Administrative/server access, matching the clinic's other clinical tables.
grant all on public.patient_photo_masks to service_role;
grant all on public.patient_photo_frames to service_role;