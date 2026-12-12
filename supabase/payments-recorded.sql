-- MakeX Lebanon · Payments received outside the portal (December 2026)
-- Run in Supabase AFTER supabase/registration-2027.sql: SQL Editor -> New query -> paste this whole file -> Run.
-- It lets the organiser record a payment that a school or club made outside the portal (cash in hand, a transfer whose
-- receipt was not sent through the portal). Such a payment has no receipt and is verified from the start: it counts in
-- the club's fees like any verified payment, the simulator fee included. It is safe to run again, and it changes no row.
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

COMMIT;

-- Tell the API layer of Supabase about the change at once (harmless when it already knows).
NOTIFY pgrst, 'reload schema';

-- Read this one row. receipt_optional = true; guard = 1; payments_locked = true; payments_policies = 0.
-- recorded_payments = the payments recorded by the organiser so far (0 on the first run).
SELECT 'Recorded payments are ready' AS result,
       (SELECT bool_and(is_nullable = 'YES') FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'reg_payments' AND column_name IN ('receipt_path', 'receipt_type')) AS receipt_optional,
       (SELECT count(*) FROM pg_constraint
         WHERE conrelid = 'public.reg_payments'::regclass AND conname = 'reg_payments_recorded') AS guard,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_payments'::regclass) AS payments_locked,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_payments') AS payments_policies,
       (SELECT count(*) FROM public.reg_payments WHERE receipt_path IS NULL) AS recorded_payments;
