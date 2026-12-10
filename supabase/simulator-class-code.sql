-- MakeX Lebanon · Class code per school or club (December 2026)
-- Run in Supabase AFTER supabase/simulator-signup.sql: SQL Editor -> New query -> paste this whole file -> Run.
-- Run it BEFORE the portal version with class codes is deployed, and read the last row. It is safe to run again: it only
-- adds what is missing and gives a class code to the approved accounts that have none. It never changes a code that is
-- set, a student code, or a use row. A portal deployed before this file keeps working: it shows no class code.
-- Same rules as the other files: only the portal's server (service role key) reads or writes; row level security stays
-- ON with no policy; never turn on Realtime for these tables. One exception to "no function, no trigger": the guard of
-- section 2, which only refuses a code that is already used as the other kind of code.
BEGIN;

-- 1. One class code per school or club: for its students who are not registered for the competition. Same form as a
--    student code (8 characters from 31, no 0 O 1 I L; the simulator shows it as FIRE-XXXX-XXXX), so that nobody can
--    tell a class code from a student code. Empty until the account is approved (the portal makes it then).
ALTER TABLE public.reg_accounts ADD COLUMN IF NOT EXISTS sim_class_code text
  CONSTRAINT reg_accounts_sim_class_code_form CHECK (sim_class_code ~ '^[2-9A-HJKMNP-Z]{8}$');
-- No two schools or clubs share a class code.
CREATE UNIQUE INDEX IF NOT EXISTS reg_accounts_sim_class_code ON public.reg_accounts (sim_class_code);

-- 2. A code is never both a student code and a class code. The guard refuses the second one with the same error as the
--    unique index of its own column (unique_violation, the index named in the message, never the code), so the portal
--    draws a new code, as it does for any clash. The lock makes two writes of the same code at the same moment wait for
--    each other. Nobody can call it: it only runs as a trigger.
CREATE OR REPLACE FUNCTION public.reg_sim_code_not_shared() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'reg_students' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('reg_sim_code ' || NEW.sim_code, 0));
    IF EXISTS (SELECT 1 FROM public.reg_accounts WHERE sim_class_code = NEW.sim_code) THEN
      RAISE EXCEPTION USING ERRCODE = 'unique_violation', CONSTRAINT = 'reg_students_sim_code',
        MESSAGE = 'duplicate key value violates unique constraint "reg_students_sim_code"',
        DETAIL = 'This code is the class code of a school or club.';
    END IF;
  ELSIF NEW.sim_class_code IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('reg_sim_code ' || NEW.sim_class_code, 0));
    IF EXISTS (SELECT 1 FROM public.reg_students WHERE sim_code = NEW.sim_class_code) THEN
      RAISE EXCEPTION USING ERRCODE = 'unique_violation', CONSTRAINT = 'reg_accounts_sim_class_code',
        MESSAGE = 'duplicate key value violates unique constraint "reg_accounts_sim_class_code"',
        DETAIL = 'This code is the code of a student.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reg_sim_code_not_shared() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS reg_students_sim_code_not_shared ON public.reg_students;
CREATE TRIGGER reg_students_sim_code_not_shared BEFORE INSERT OR UPDATE OF sim_code ON public.reg_students
  FOR EACH ROW EXECUTE FUNCTION public.reg_sim_code_not_shared();
DROP TRIGGER IF EXISTS reg_accounts_sim_class_code_not_shared ON public.reg_accounts;
CREATE TRIGGER reg_accounts_sim_class_code_not_shared BEFORE INSERT OR UPDATE OF sim_class_code ON public.reg_accounts
  FOR EACH ROW EXECUTE FUNCTION public.reg_sim_code_not_shared();

-- 3. Every approved account without a class code gets one now (each character from two random bytes, as the student
--    codes). A code already used (by a student or another account) is drawn again. Suspended accounts get theirs when
--    the organiser reactivates them; new accounts when they are approved.
DO $$
DECLARE
  acc uuid;
  tries int;
BEGIN
  FOR acc IN SELECT id FROM public.reg_accounts WHERE status = 'approved' AND sim_class_code IS NULL ORDER BY id LOOP
    tries := 0;
    LOOP
      BEGIN
        UPDATE public.reg_accounts SET sim_class_code = (
             substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
          || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (get_byte(uuid_send(gen_random_uuid()), 0) * 256 + get_byte(uuid_send(gen_random_uuid()), 0)) % 31, 1)
        ) WHERE id = acc AND sim_class_code IS NULL;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        tries := tries + 1;
        IF tries >= 5 THEN RAISE; END IF;
      END;
    END LOOP;
  END LOOP;
END $$;

-- 4. Use of the simulators with a class code: one row per school or club, per simulator, per day (Beirut day), with no
--    student (student_id empty). Nothing else: no time, no device, no count. The rows of student codes stay as they are:
--    one per student row, per simulator, per day. The primary key becomes two unique indexes, because a class row has no
--    student. Removing the account removes its rows. reg_sim_use_once_a_day counts an empty student as one value (NULLS
--    NOT DISTINCT, Postgres 15 or later, as on Supabase), so the portal writes a class row with ON CONFLICT DO NOTHING,
--    as a student row: a second check on the same day adds nothing and writes no ERROR in the database log.
--    reg_sim_use_class_day was a partial index of a first draft of this file, which ON CONFLICT of the portal cannot name.
CREATE UNIQUE INDEX IF NOT EXISTS reg_sim_use_student_day ON public.reg_sim_use (student_id, game, used_on);
ALTER TABLE public.reg_sim_use DROP CONSTRAINT IF EXISTS reg_sim_use_pkey;
ALTER TABLE public.reg_sim_use ALTER COLUMN student_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS reg_sim_use_once_a_day ON public.reg_sim_use (student_id, account_id, game, used_on) NULLS NOT DISTINCT;
DROP INDEX IF EXISTS public.reg_sim_use_class_day;

-- 5. The use table stays locked: RLS on, no policy, no rights for anon/authenticated, rights for the server.
ALTER TABLE public.reg_sim_use ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reg_sim_use FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reg_sim_use TO service_role;

COMMIT;

-- Tell the API layer of Supabase about the new column at once (harmless when it already knows).
NOTIFY pgrst, 'reload schema';

-- Read this one row. approved_without_class_code = 0; codes_shared_with_students = 0; guards = 2;
-- use_table_locked = true; use_table_policies = 0. class_codes = the number of approved accounts (plus suspended ones
-- that had a code before).
SELECT 'Class codes are ready' AS result,
       (SELECT count(*) FROM public.reg_accounts WHERE sim_class_code IS NOT NULL) AS class_codes,
       (SELECT count(*) FROM public.reg_accounts WHERE status = 'approved' AND sim_class_code IS NULL) AS approved_without_class_code,
       (SELECT count(*) FROM public.reg_accounts a JOIN public.reg_students s ON s.sim_code = a.sim_class_code) AS codes_shared_with_students,
       (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal
           AND tgname IN ('reg_students_sim_code_not_shared', 'reg_accounts_sim_class_code_not_shared')) AS guards,
       (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_sim_use'::regclass) AS use_table_locked,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_sim_use') AS use_table_policies;
