-- Two face photographs were masked successfully on 9 Dec and then marked
-- "failed" by a second preparation pass that tripped on a duplicate frame row.
-- The masked files exist in storage (checked: both return 200, image/jpeg).
-- This puts the two rows back to "masked" so the pair shows again.
--
-- Safe to run more than once. Touches only rows that have a masked copy on
-- the current recipe and are wrongly marked failed. Expected: 2 rows.
-- Works with the published build as it is; no publish needed for this part.

update public.patient_photo_masks
   set outcome = 'masked',
       reason  = null
 where outcome = 'failed'
   and mask_recipe = 'mosaic-blur-1'
   and masked_url like '%/masked/' || photo_id::text || '-mosaic-blur-1.jpg'
returning photo_id, outcome;
