-- MakeX Lebanon · Payments received outside the portal (December 2026)
-- Run in Supabase AFTER supabase/registration-2027.sql: SQL Editor -> New query -> paste this whole file -> Run.
-- It lets the organiser record a payment that a school or club made outside the portal (cash in hand, a transfer whose
-- receipt was not sent through the portal). Such a payment has no receipt and is verified from the start: it counts in
-- the club's fees like any verified payment, the simulator fee included. It also adds the small table of the payments the
-- organiser removed (their ids). It is safe to run again, and it changes no row.
-- A portal deployed before this file keeps working: only "Record a payment" answers that the database is not ready.
-- Same rules as the other files: only the portal's server (service role key) reads or writes; row level security stays
-- ON with no policy; no view, function, policy or trigger; never turn on Realtime for these tables.
BEGIN;

-- 1. A payment sent by a school keeps its receipt (the path of the file and its type). A payment recorded by the
--    organiser has neither, so both columns may now be empty.
ALTER TABLE public.reg_payments ALTER COLUMN receipt_path DROP NOT NULL;
ALTER TABLE public.reg_payments ALTER COLUMN receipt_type DROP NOT NULL;

-- 2. Both empty or both filled in; and a payment without a receipt is always verified (the organiser received the
--    money). A payment recorded by mistake is removed by the organiser, never rejected.
ALTER TABLE public.reg_payments DROP CONSTRAINT IF EXISTS reg_payments_recorded;
ALTER TABLE public.reg_payments ADD CONSTRAINT reg_payments_recorded
  CHECK ((receipt_path IS NULL) = (receipt_type IS NULL) AND (receipt_path IS NOT NULL OR status = 'verified'));

-- 3. A payment the organiser removes keeps its id here (the id and when, nothing else), so that it is never recorded
--    again: after a lost answer the record window sends the same id again, and a press still on its way when the payment
--    was removed must not bring it back. Locked like the other tables: RLS on, no policy, no rights for anon and
--    authenticated; the server only adds and reads.
CREATE TABLE IF NOT EXISTS public.reg_removed_payments (
  id         uuid        PRIMARY KEY,
  removed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.reg_removed_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reg_removed_payments FROM anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.reg_removed_payments TO service_role;

COMMIT;

-- Tell the API layer of Supabase about the changes and the new table at once (harmless when it already knows).
NOTIFY pgrst, 'reload schema';

-- Read this one row. receipt_optional = true; guard = 1; payments_locked = true; payments_policies = 0 (both for
-- reg_payments and reg_removed_payments). recorded_payments = the payments recorded by the organiser so far (0 on the
-- first run).
SELECT 'Recorded payments are ready' AS result,
       (SELECT bool_and(is_nullable = 'YES') FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'reg_payments' AND column_name IN ('receipt_path', 'receipt_type')) AS receipt_optional,
       (SELECT count(*) FROM pg_constraint
         WHERE conrelid = 'public.reg_payments'::regclass AND conname = 'reg_payments_recorded') AS guard,
       (SELECT bool_and(relrowsecurity) FROM pg_class
         WHERE oid IN ('public.reg_payments'::regclass, 'public.reg_removed_payments'::regclass)) AS payments_locked,
       (SELECT count(*) FROM pg_policies
         WHERE schemaname = 'public' AND tablename IN ('reg_payments', 'reg_removed_payments')) AS payments_policies,
       (SELECT count(*) FROM public.reg_payments WHERE receipt_path IS NULL) AS recorded_payments;
