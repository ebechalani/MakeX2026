-- MakeX Lebanon · Simulator sign-up (December 2026)
-- Run in Supabase AFTER supabase/registration-2027.sql: SQL Editor -> New query -> paste this whole file -> Run.
-- Run it twice: once before the portal is deployed, and once more right after. It is safe to run again: it only adds
-- what is missing and fills empty dates. It never changes a code, a date that is set, an agreement, or a use row.
-- Same rules as the registration file: only the portal's server (service role key) reads or writes; row level
-- security is ON with no policy; no view, no function, no trigger; never turn on Realtime for these tables.
BEGIN;

-- 1. One simulator code per student row (a child in two categories has two rows, so two codes; both work).
--    The database makes it: for the students already there when this file runs, and for every new student.
--    8 characters from 31 (no 0 O 1 I L). The simulator shows it as FIRE-XXXX-XXXX.
--    Each character comes from two random bytes (two fresh gen_random_uuid(), the strong generator of Postgres),
--    so the 31 characters are almost exactly equally likely.
ALTER TABLE public.reg_students ADD COLUMN IF NOT EXISTS sim_code text NOT NULL DEFAULT (
     substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
  || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
) CONSTRAINT reg_students_sim_code_form CHECK (sim_code ~ '^[2-9A-HJKMNP-Z]{8}$');
-- No two students share a code. (If this line ever fails on the first run, run the whole file again: new codes are drawn.)
CREATE UNIQUE INDEX IF NOT EXISTS reg_students_sim_code ON public.reg_students (sim_code);

-- 2. The simulator fee of a school or club (USD 20, once per account), and its agreement to the use record.
--    sim_fee_stop_on: the first day on which its codes stop if the fee is not paid (Beirut day).
--      Empty = the 7 days have not started (the account is not approved yet).
--      The portal fills it when the organiser approves the account: approval day + 7, never before 19 December 2026.
--    sim_fee_waived: true = no simulator fee for this account (the organiser's own account for students without a club).
--    sim_consent_at: when the school or club agreed that we record on which days each student uses which simulator.
--      Empty = no use is recorded for its students (their codes still work). New sign-ups agree when they sign up.
ALTER TABLE public.reg_accounts ADD COLUMN IF NOT EXISTS sim_fee_stop_on date;
ALTER TABLE public.reg_accounts ADD COLUMN IF NOT EXISTS sim_fee_waived boolean NOT NULL DEFAULT false;
ALTER TABLE public.reg_accounts ADD COLUMN IF NOT EXISTS sim_consent_at timestamptz;

--    Accounts that are approved (or suspended after approval) when this file runs: their 7 days start on
--    12 December 2026 (or today, when this file is run after that day). Only empty dates are filled.
UPDATE public.reg_accounts
   SET sim_fee_stop_on = GREATEST((now() AT TIME ZONE 'Asia/Beirut')::date, DATE '2026-12-12') + 7
 WHERE sim_fee_stop_on IS NULL
   AND status IN ('approved', 'suspended');

-- 3. Use of the simulators: one row per student row, per simulator, per day (Beirut day). Nothing else about a child:
--    no time of day, no score, no address, no device. Removing a student removes its rows. Rows older than 90 days
--    are deleted (portal README, "Simulator use: what is kept").
CREATE TABLE IF NOT EXISTS public.reg_sim_use (
  student_id uuid NOT NULL REFERENCES public.reg_students (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.reg_accounts (id) ON DELETE CASCADE,
  game       text NOT NULL CHECK (game ~ '^[a-z0-9-]{2,40}$'),
  used_on    date NOT NULL CHECK (used_on >= DATE '2026-12-01'),
  PRIMARY KEY (student_id, game, used_on)
);
CREATE INDEX IF NOT EXISTS reg_sim_use_account ON public.reg_sim_use (account_id, used_on);
CREATE INDEX IF NOT EXISTS reg_sim_use_day ON public.reg_sim_use (used_on);

-- 4. Lock the new table like the others: RLS on, no policy, no rights for anon/authenticated, rights for the server.
ALTER TABLE public.reg_sim_use ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reg_sim_use FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reg_sim_use TO service_role;

COMMIT;

-- Tell the API layer of Supabase about the new columns and the new table at once (harmless when it already knows).
NOTIFY pgrst, 'reload schema';

-- Read this one row. students = different_codes; approved_without_date = 0; earliest_stop_day = 2026-12-19 (when run
-- before 12 December 2026); use_table_locked = true; use_table_policies = 0; realtime_tables = 0.
SELECT 'Simulator sign-up is ready' AS result,
       (SELECT count(*) FROM public.reg_students) AS students,
       (SELECT count(DISTINCT sim_code) FROM public.reg_students) AS different_codes,
       (SELECT count(*) FROM public.reg_accounts WHERE status = 'approved' AND sim_fee_stop_on IS NULL) AS approved_without_date,
       (SELECT min(sim_fee_stop_on) FROM public.reg_accounts) AS earliest_stop_day,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_sim_use'::regclass) AS use_table_locked,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_sim_use') AS use_table_policies,
       (SELECT count(*) FROM pg_publication_tables WHERE schemaname = 'public' AND tablename LIKE 'reg\_%') AS realtime_tables;
