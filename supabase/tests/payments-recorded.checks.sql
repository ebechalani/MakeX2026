-- MakeX Lebanon · Payments received outside the portal: checks for supabase/payments-recorded.sql on a local Postgres.
-- Order (see the README, "For developers"): after the class code checks, run supabase/payments-recorded.sql twice, then
-- this file. Run it with psql -v ON_ERROR_STOP=1: every check raises 'FAIL: ...' when it does not hold, and the last line
-- prints 'all recorded payment checks passed'. The data checks (2) run inside BEGIN ... ROLLBACK and leave nothing behind.

-- 1. Objects: both receipt columns may be empty; the guard exists once, with its rule; the other checks of reg_payments
--    are unchanged; RLS on, no policy, no right for anon or authenticated, all four for the server; reg_removed_payments
--    has only its id (the key) and removed_at, RLS on, no policy, no right for anon or authenticated, and the server may
--    only read and add rows; no function, view, trigger or policy came with this file.
DO $$
DECLARE
  n int;
  def text;
BEGIN
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'reg_payments' AND column_name IN ('receipt_path', 'receipt_type')
     AND is_nullable = 'YES';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % of receipt_path and receipt_type may be empty, not 2', n; END IF;
  RAISE NOTICE 'ok: receipt_path and receipt_type may be empty';

  SELECT count(*) INTO n FROM pg_constraint WHERE conrelid = 'public.reg_payments'::regclass AND conname = 'reg_payments_recorded';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % guards reg_payments_recorded, not 1', n; END IF;
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conrelid = 'public.reg_payments'::regclass AND conname = 'reg_payments_recorded';
  IF def NOT LIKE '%receipt_path IS NULL%receipt_type IS NULL%' OR def NOT LIKE '%verified%' THEN
    RAISE EXCEPTION 'FAIL: the guard reads %', def;
  END IF;
  RAISE NOTICE 'ok: the guard reg_payments_recorded exists once: %', def;

  SELECT count(*) INTO n FROM pg_constraint WHERE conrelid = 'public.reg_payments'::regclass AND contype = 'c'
     AND conname IN ('reg_payments_reviewed', 'reg_payments_reject_note', 'reg_payments_receipt_path_check',
                     'reg_payments_receipt_type_check', 'reg_payments_status_check', 'reg_payments_amount_cents_check');
  IF n <> 6 THEN RAISE EXCEPTION 'FAIL: % of the six earlier checks of reg_payments are left', n; END IF;
  RAISE NOTICE 'ok: the earlier checks of reg_payments are all still there';

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_payments'::regclass) THEN
    RAISE EXCEPTION 'FAIL: row level security is off on reg_payments';
  END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_payments';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % policies on reg_payments', n; END IF;
  IF has_table_privilege('anon', 'public.reg_payments', 'SELECT') OR has_table_privilege('authenticated', 'public.reg_payments', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated has a right on reg_payments';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.reg_payments', 'SELECT') AND has_table_privilege('service_role', 'public.reg_payments', 'INSERT')
          AND has_table_privilege('service_role', 'public.reg_payments', 'UPDATE') AND has_table_privilege('service_role', 'public.reg_payments', 'DELETE')) THEN
    RAISE EXCEPTION 'FAIL: the server lost a right on reg_payments';
  END IF;
  RAISE NOTICE 'ok: reg_payments: RLS on, no policy, no right for anon or authenticated, all four for the server';

  SELECT count(*) INTO n FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reg_removed_payments';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: reg_removed_payments has % columns, not 2', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reg_removed_payments'
                  AND column_name = 'id' AND data_type = 'uuid' AND is_nullable = 'NO')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'reg_removed_payments'
                     AND column_name = 'removed_at' AND data_type = 'timestamp with time zone' AND is_nullable = 'NO'
                     AND column_default = 'now()') THEN
    RAISE EXCEPTION 'FAIL: the columns of reg_removed_payments are not id uuid and removed_at timestamptz default now()';
  END IF;
  SELECT count(*) INTO n FROM pg_constraint WHERE conrelid = 'public.reg_removed_payments'::regclass AND contype = 'p'
     AND pg_get_constraintdef(oid) = 'PRIMARY KEY (id)';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: the id is not the key of reg_removed_payments'; END IF;
  RAISE NOTICE 'ok: reg_removed_payments holds only its id (the key) and removed_at';

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_removed_payments'::regclass) THEN
    RAISE EXCEPTION 'FAIL: row level security is off on reg_removed_payments';
  END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_removed_payments';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % policies on reg_removed_payments', n; END IF;
  IF has_table_privilege('anon', 'public.reg_removed_payments', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
     OR has_table_privilege('authenticated', 'public.reg_removed_payments', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated has a right on reg_removed_payments';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.reg_removed_payments', 'SELECT')
          AND has_table_privilege('service_role', 'public.reg_removed_payments', 'INSERT'))
     OR has_table_privilege('service_role', 'public.reg_removed_payments', 'UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
    RAISE EXCEPTION 'FAIL: the server may do more or less than read and add rows of reg_removed_payments';
  END IF;
  RAISE NOTICE 'ok: reg_removed_payments: RLS on, no policy, no right for anon or authenticated, the server only reads and adds';

  SELECT count(*) INTO n FROM pg_trigger
   WHERE tgrelid IN ('public.reg_payments'::regclass, 'public.reg_removed_payments'::regclass) AND NOT tgisinternal;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % triggers on reg_payments and reg_removed_payments', n; END IF;
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
   WHERE s.nspname = 'public' AND p.proname <> 'reg_sim_code_not_shared';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % functions in public besides the class code guard', n; END IF;
  SELECT count(*) INTO n FROM pg_views WHERE schemaname = 'public';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % views in public', n; END IF;
  RAISE NOTICE 'ok: no trigger on reg_payments or reg_removed_payments, no new function, no view';
END $$;

-- 2. Data: a recorded payment (no receipt, verified) is accepted; without a receipt it can never be pending or rejected;
--    a path without a type (or a type without a path) is refused; a school's payment still needs a receipt path of the
--    server's form, and still starts as pending; the recorded payment can be deleted. As the server (service_role): the
--    id of a removed payment is kept once (the same id again is a unique_violation, which the portal ignores) and read
--    back; changing or deleting it is refused.
BEGIN;
DO $$
DECLARE
  acc uuid;
  rec uuid := gen_random_uuid();
  sch uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at, status)
  VALUES ('check-recorded', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Check Club', 'club', 'Check Person', '+9613123456',
          'recorded@example.org', now(), 'approved')
  RETURNING id INTO acc;

  INSERT INTO public.reg_payments (id, account_id, method, amount_cents, paid_on, reference, receipt_path, receipt_type, status, reviewed_at)
  VALUES (rec, acc, 'cash', 2000, '2026-12-12', 'Cash at the training', NULL, NULL, 'verified', now());
  RAISE NOTICE 'ok: a recorded payment (no receipt, verified) is accepted';

  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type)
    VALUES (acc, 'cash', 2000, '2026-12-12', NULL, NULL);
    RAISE EXCEPTION 'FAIL: a pending payment without a receipt was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a pending payment without a receipt refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_payments SET status = 'rejected', review_note = 'mistake', reviewed_at = now() WHERE id = rec;
    RAISE EXCEPTION 'FAIL: a recorded payment was rejected';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: rejecting a recorded payment refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_payments SET status = 'pending', reviewed_at = NULL WHERE id = rec;
    RAISE EXCEPTION 'FAIL: a recorded payment went back to pending';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a recorded payment cannot go back to pending (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type, status, reviewed_at)
    VALUES (acc, 'cash', 2000, '2026-12-12', NULL, 'application/pdf', 'verified', now());
    RAISE EXCEPTION 'FAIL: a receipt type without a path was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a receipt type without a path refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type, status, reviewed_at)
    VALUES (acc, 'cash', 2000, '2026-12-12', acc || '/' || gen_random_uuid() || '/' || gen_random_uuid() || '.pdf', NULL, 'verified', now());
    RAISE EXCEPTION 'FAIL: a receipt path without a type was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a receipt path without a type refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type)
    VALUES (acc, 'omt', 100, '2026-12-01', '../../etc/passwd', 'application/pdf');
    RAISE EXCEPTION 'FAIL: a free-form receipt_path was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a free-form receipt_path is still refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type, status, reviewed_at)
    VALUES (acc, 'cash', 0, '2026-12-12', NULL, NULL, 'verified', now());
    RAISE EXCEPTION 'FAIL: a recorded payment of 0 was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a recorded payment of 0 refused (check_violation)';
  END;

  INSERT INTO public.reg_payments (id, account_id, method, amount_cents, paid_on, reference, receipt_path, receipt_type)
  VALUES (sch, acc, 'omt', 2000, '2026-12-12', 'OMT-9', acc || '/' || sch || '/' || gen_random_uuid() || '.pdf', 'application/pdf');
  IF (SELECT status FROM public.reg_payments WHERE id = sch) <> 'pending' THEN RAISE EXCEPTION 'FAIL: a school payment did not start as pending'; END IF;
  UPDATE public.reg_payments SET status = 'rejected', review_note = 'Wrong amount', reviewed_at = now() WHERE id = sch;
  RAISE NOTICE 'ok: a school payment with a receipt starts as pending and can still be rejected';

  DELETE FROM public.reg_payments WHERE id = rec AND receipt_path IS NULL;
  IF EXISTS (SELECT 1 FROM public.reg_payments WHERE id = rec) THEN RAISE EXCEPTION 'FAIL: the recorded payment was not removed'; END IF;
  RAISE NOTICE 'ok: a recorded payment can be removed';

  SET LOCAL ROLE service_role;
  INSERT INTO public.reg_removed_payments (id) VALUES (rec);
  BEGIN
    INSERT INTO public.reg_removed_payments (id) VALUES (rec);
    RAISE EXCEPTION 'FAIL: the id of a removed payment was kept twice';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok: the id of a removed payment is kept once (unique_violation)';
  END;
  IF NOT EXISTS (SELECT 1 FROM public.reg_removed_payments WHERE id = rec AND removed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'FAIL: the server cannot read the id it kept';
  END IF;
  RAISE NOTICE 'ok: the server keeps the id of a removed payment and reads it back';
  BEGIN
    UPDATE public.reg_removed_payments SET removed_at = now() WHERE id = rec;
    RAISE EXCEPTION 'FAIL: the server changed a kept id';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: the server cannot change a kept id (insufficient_privilege)';
  END;
  BEGIN
    DELETE FROM public.reg_removed_payments WHERE id = rec;
    RAISE EXCEPTION 'FAIL: the server deleted a kept id';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: the server cannot delete a kept id (insufficient_privilege)';
  END;
  RESET ROLE;
END $$;
ROLLBACK;

SELECT 'all recorded payment checks passed';
