-- Scheduled retries for journey messages Meta refused, and a per-journey
-- exclusion list.
--
-- ── Why this exists ──
--
-- The birthday campaign reached 1,047 patients. Meta declined 325 of them with
-- Twilio 63049, 103 with 63024 and 7 with 63032. Until now the failures page
-- could only list those people: there was no way to send to them again, so a
-- third of the campaign simply never arrived and nobody could do anything
-- about it.
--
-- 63049 is not a broken number. It is Meta's per-user marketing cap, counted
-- across every business that messages that person, and it clears by itself.
-- Meta asks for a 24-hour wait before resending; a quicker retry usually fails
-- again AND can extend the block by another day. So a retry is not something
-- to fire off in a loop - it has to be scheduled, and the schedule has to
-- survive a page close, which means it lives here rather than in a browser.
--
-- ── Why a table rather than reusing the enrollment ──
--
-- comms_journey_enrollments already has next_action_at and retry_count, so a
-- retry could have been expressed by rewinding the enrollment to its message
-- node. It is not, for two reasons. Rewinding would re-run the whole graph
-- from that node, firing any delay and decision steps downstream a second
-- time; and comms_journey_message_log is unique on
-- (enrollment_id, node_id, channel), so the second pass would overwrite the
-- record of the first failure - erasing the evidence of what Meta refused.
-- A separate row per attempt keeps that history intact.
--
-- Nothing below renames, drops or tightens anything that already exists, so
-- the CURRENTLY PUBLISHED build keeps working untouched: it simply never reads
-- these two tables.

-- ── One row per scheduled attempt ──

create table if not exists public.comms_journey_retries (
  id              uuid primary key default gen_random_uuid(),

  journey_id      uuid not null references public.comms_journeys(id) on delete cascade,

  -- The log row being resent. The resend UPDATES this same row rather than
  -- inserting a new one, because of the (enrollment_id, node_id, channel)
  -- unique constraint on the log - see above.
  message_log_id  uuid not null references public.comms_journey_message_log(id) on delete cascade,

  -- Kept so the runner can resend without re-deriving them from the log, and
  -- so a row still says who it was for after a log row is gone. Nullable on
  -- purpose: a message can be logged against a patient who was since merged
  -- away, and losing the patient should not delete the retry history.
  enrollment_id   uuid references public.comms_journey_enrollments(id) on delete set null,
  patient_id      uuid references public.patients(id) on delete set null,

  -- The code that caused this schedule - '63049' in practice. Recorded per row
  -- rather than assumed, so the ladder a row follows is a fact about the row
  -- and not a guess made later.
  error_code      text not null,

  attempt         integer not null default 1 check (attempt >= 1),

  -- Earliest the runner may send this. Never inside Meta's 24 hours.
  not_before      timestamptz not null,

  status          text not null default 'scheduled'
                    check (status in ('scheduled', 'sent', 'failed', 'cancelled')),

  -- What happened on this attempt, for the "Next retry" column to explain
  -- itself rather than just going quiet.
  last_error_code text,
  last_error      text,

  -- ── Why "sent" is not the end of the story ──
  --
  -- Twilio ACCEPTS a message and answers 201; Meta's refusal arrives minutes
  -- later on the status webhook and lands on the log row. So a row marked sent
  -- at dispatch has not necessarily arrived, and the runner revisits it once
  -- the webhook has had time. This records that the revisit happened - without
  -- it the row would be re-examined every fifteen minutes for ever, because
  -- the check itself updates the row it is checking.
  reconciled_at   timestamptz,

  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.comms_journey_retries is
  'One row per scheduled resend of a journey message Meta refused (Twilio 63049). Written from the Status code failures page and drained by comms-process-journeys once not_before has passed. Attempts follow 24h, 48h, 72h - Meta blocks a resend inside 24 hours of the refusal.';

comment on column public.comms_journey_retries.not_before is
  'Earliest permitted send. Always at least 24 hours after the failure: retrying sooner usually fails again and can extend the block by another day.';

-- ── The constraint that stops a double send ──
--
-- The real hazard here is sending the same patient the same marketing message
-- twice. The page is operated by people who may click Schedule twice, on two
-- tabs, or a minute apart; and the runner inserts the next attempt itself. A
-- partial unique index makes a second open schedule for one message
-- impossible at the database, rather than relying on every caller to check
-- first. Closed rows (sent/failed/cancelled) are deliberately not covered, so
-- the full ladder of past attempts is still kept.
create unique index if not exists comms_journey_retries_one_open
  on public.comms_journey_retries (message_log_id)
  where status = 'scheduled';

-- What the runner asks for every pass: the due ones, oldest first.
create index if not exists comms_journey_retries_due_idx
  on public.comms_journey_retries (not_before)
  where status = 'scheduled';

-- What the failures page asks for: this journey's rows.
create index if not exists comms_journey_retries_journey_idx
  on public.comms_journey_retries (journey_id, created_at desc);

-- Dispatched resends still awaiting their webhook verdict.
create index if not exists comms_journey_retries_unreconciled_idx
  on public.comms_journey_retries (updated_at)
  where status = 'sent' and reconciled_at is null;

alter table public.comms_journey_retries enable row level security;

-- Clinic data is staff-only at the database, and a new table gets the same
-- restrictive gate as every other one.
drop policy if exists signed_in_must_be_staff on public.comms_journey_retries;
create policy signed_in_must_be_staff on public.comms_journey_retries
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

-- ...and its own policies ask the same question rather than USING (true), so
-- access never rests on that one rule alone.
drop policy if exists "Authenticated staff can read comms_journey_retries" on public.comms_journey_retries;
create policy "Authenticated staff can read comms_journey_retries" on public.comms_journey_retries
  for select to authenticated
  using ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can schedule comms_journey_retries" on public.comms_journey_retries;
create policy "Authenticated staff can schedule comms_journey_retries" on public.comms_journey_retries
  for insert to authenticated
  with check ((select public.is_active_staff()));

-- Cancelling a schedule is an update, so staff need it. The runner writes
-- outcomes on the service key, which RLS does not apply to.
drop policy if exists "Authenticated staff can cancel comms_journey_retries" on public.comms_journey_retries;
create policy "Authenticated staff can cancel comms_journey_retries" on public.comms_journey_retries
  for update to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

-- RLS decides WHICH ROWS, never which columns, and Supabase grants ALL on a
-- new public table by default, so the blanket grant comes off first. Staff may
-- cancel a schedule and record why; they may not rewrite which message it
-- points at, move its send time, or advance its attempt number - those belong
-- to the runner. No delete for anybody: a retry that happened is history.
revoke all on public.comms_journey_retries from anon, authenticated;
grant select, insert on public.comms_journey_retries to authenticated;
grant update (status, last_error, updated_at) on public.comms_journey_retries to authenticated;

-- ── Who this journey must stop messaging ──

create table if not exists public.comms_journey_exclusions (
  id          uuid primary key default gen_random_uuid(),

  journey_id  uuid not null references public.comms_journeys(id) on delete cascade,
  patient_id  uuid not null references public.patients(id) on delete cascade,

  -- The failure that prompted it, when it came from the failures page.
  error_code  text,
  reason      text,
  excluded_by uuid,
  created_at  timestamptz not null default now(),

  -- Excluding somebody twice is the same as excluding them once.
  unique (journey_id, patient_id)
);

comment on table public.comms_journey_exclusions is
  'Patients this one journey must not message again. Deliberately per-journey, not a clinic-wide opt-out: somebody dropped from a marketing campaign still gets their appointment reminders, invoices and prescriptions, which are sent by entirely separate functions that do not read this table.';

create index if not exists comms_journey_exclusions_journey_idx
  on public.comms_journey_exclusions (journey_id);

alter table public.comms_journey_exclusions enable row level security;

drop policy if exists signed_in_must_be_staff on public.comms_journey_exclusions;
create policy signed_in_must_be_staff on public.comms_journey_exclusions
  as restrictive for all to authenticated
  using ((select public.is_active_staff()))
  with check ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can read comms_journey_exclusions" on public.comms_journey_exclusions;
create policy "Authenticated staff can read comms_journey_exclusions" on public.comms_journey_exclusions
  for select to authenticated
  using ((select public.is_active_staff()));

drop policy if exists "Authenticated staff can exclude from a journey" on public.comms_journey_exclusions;
create policy "Authenticated staff can exclude from a journey" on public.comms_journey_exclusions
  for insert to authenticated
  with check ((select public.is_active_staff()));

-- Putting somebody back into a journey is a delete, which is why this table
-- allows one where comms_journey_retries does not: an exclusion is a current
-- instruction that staff may withdraw, not a record of something that happened.
drop policy if exists "Authenticated staff can include again" on public.comms_journey_exclusions;
create policy "Authenticated staff can include again" on public.comms_journey_exclusions
  for delete to authenticated
  using ((select public.is_active_staff()));

revoke all on public.comms_journey_exclusions from anon, authenticated;
grant select, insert, delete on public.comms_journey_exclusions to authenticated;
