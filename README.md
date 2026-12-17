# MakeX 2026 — Competition Management System

## Setup

1. Create a Supabase project at https://supabase.com
2. Run `supabase/schema.sql` in the Supabase SQL editor
3. Copy `.env.local` and fill in your Supabase URL and anon key
4. Run `npm install && npm run dev`
5. Deploy to Vercel: connect repo and add environment variables

## Pages

- `/` — Homepage with links to all views
- `/admin` — Admin management (categories, passations, results)
- `/judge` — Judge interface (queue, scoring, signatures)
- `/coach` — Coach/teacher team tracker
- `/live` — Public display screen (NOW/NEXT/PREPARE)
- `/registration` — Registration 2027 for schools and clubs (sign-up, students, payment receipts)
- `/registration/admin` — Registration 2027 for the organiser (accounts, prices, payments, Excel export)

## Supabase Realtime

Enable realtime for the `passations`, `categories`, and `tables` tables in the Supabase dashboard under Database > Replication.

## Deploy

Push to GitHub and connect to Vercel. Add environment variables in Vercel dashboard.

## Registration 2027

### What it does

- `/registration` lets schools and clubs sign up, wait for approval, add their students to a category (with an age check on the reference date), see the amount to pay (only categories with a price count) and send payment receipts.
- `/registration/admin` is for the organiser: approve accounts, set prices, verify payments, see the totals and download the students as an Excel file. No public page links to it.

### Setup (once)

1. **Supabase → Project Settings → API Keys:** create a dedicated secret key (Secret keys → New) named `registration-2027`. If it ever leaks, delete that key alone; the rest of the portal keeps working. (If the project only has the legacy keys, use the `service_role` key; rotating it later also changes the anon key of the whole portal.)
2. **Vercel → Project → Settings → Environment Variables, Production only:**
   - `SUPABASE_SERVICE_ROLE_KEY` = that key, marked **Sensitive**. Never put it in a `NEXT_PUBLIC_` variable, and do not add it to Preview: a preview build runs the code of any branch.
   - `REGISTRATION_ADMIN_PASSWORD` = **at least 20 random characters made by a password manager** (or let the browser suggest a strong password and save it: you type this password to log in), without the word `makex`, marked **Sensitive**. The server refuses a value shorter than 16 characters, with fewer than 10 different characters, made of digits only, or containing `makex` in any letter case; the organiser log-in then answers "Organiser login is not set up." It is used only by `/registration/admin`; changing it logs out every open organiser session of this section. The old `/admin` keeps its own `ADMIN_PASSWORD`: if that one is not set in Vercel, set it too, so that the old built-in fallback is never used.
   - Never set `REGISTRATION_DEMO_STORE`.
   - Keep **Vercel → Settings → Git → Git Fork Protection** on.
3. **Redeploy** (Deployments → … → Redeploy).
4. **Supabase → SQL Editor → New query:** on GitHub, open `supabase/registration-2027.sql`, press **Copy raw file**, paste it into the editor → Run. The result grid shows one row: `result` = `Registration 2027 is ready`, `categories` = `10`, `bucket_is_public` = `false`, `receipts_guard` = `1`, `realtime_tables` = `0`.
   - If `receipts_guard` is `0`, Supabase did not let the SQL editor add the guard policy (a warning says so). The bucket is still private and served only through the website. Check under Storage → Policies that every policy on `storage.objects` names its bucket, and tell the developer.
   - If `realtime_tables` is not `0`, turn Realtime off for the `reg_` tables (Database → Publications).
   - **The simulator files come after it, in this order, in the same way:** `supabase/simulator-signup.sql` (the students' simulator codes; its row starts with `Simulator sign-up is ready`), then `supabase/simulator-class-code.sql` (the class codes, see **Simulator class codes** below). The class code file needs the first one: run alone, it stops with `column "sim_code" of relation "reg_students" does not exist` and changes nothing. Each file can be run again safely.
   - **Then `supabase/payments-recorded.sql`** (payments received outside the portal, see **Payments received outside the portal** below), in the same way. Its row: `result` = `Recorded payments are ready`, `receipt_optional` = `true`, `guard` = `1`, `payments_locked` = `true`, `payments_policies` = `0`. It can be run again safely.
5. **Check in Supabase:** Storage shows `registration-receipts` as **Private**; Table Editor shows the nine `reg_` tables, each with "RLS enabled".
6. **Open `https://<your site>/registration/admin` and bookmark it.** No page links to it, and the home page's **Admin Panel** card opens the old `/admin`, a different page with a different password. Log in with the `REGISTRATION_ADMIN_PASSWORD` value from step 2, then:
   - **Settings, before sharing the link:** how schools can contact you (shown on every school screen), the currency (before any price: it cannot change later), the reference date for ages (default 1 January 2027), the payment details for bank transfer, OMT and Whish Money, and an optional closing date;
   - **Categories & prices:** set the prices when they are known.
7. **First approval and a test:** sign up a test school at `/registration/signup`, approve it in Accounts, add a student, send a payment receipt with a test photo, open the receipt from the organiser's Payments tab, then verify it. Then remove the student, reject the test payment (note "test") and reject the test account. Real schools can then sign up.
8. **Every day:** verify the new payment receipts (below).

### Approving schools

- The **Accounts** tab opens on the pending sign-ups when there are any; the badge on the tab shows how many are waiting.
- **Approve** lets the school register its students at once; **Reject**, **Suspend** and **Reactivate** also take effect at once. After each action, **Send on WhatsApp** opens a prepared message to the school.
- **Reset password** (on every row) asks for your organiser password, then shows a new password once: send the WhatsApp message, then the password in a second message.

### Simulator class codes (set-up once, before the merge)

Every approved school or club gets **one class code** for the MakeX simulators of www.makexlebanon.com, made automatically: there is no button to create it. The class code opens the starter and intermediate examples of every simulator, like a student's personal code, for the students of the club who are not registered for the competition. It registers nobody. A student added in the Students tab is registered for the competition and gets a personal code; for the other students, the club gives the class code in class.

- **Before the merge** that brings the class code, and **after `supabase/simulator-signup.sql`** (already run for the students' codes; see Setup, step 4), in **Supabase → SQL Editor → New query:** on GitHub, open `supabase/simulator-class-code.sql`, press **Copy raw file**, paste it into the editor → Run. It gives every approved account its class code and can be run again safely. Read the one row: `result` = `Class codes are ready`, `approved_without_class_code` = `0`, `codes_shared_with_students` = `0`, `guards` = `2`, `use_table_locked` = `true`, `use_table_policies` = `0`. If one of these is different, do not merge, and tell the developer. `class_codes` is only for information: the approved accounts, plus the suspended or rejected ones that already had a code (on the first run, the approved accounts).
- Until that file has run, the portal works as before, with no class code anywhere.
- The club sees its class code on its Students tab, above the students, with **Copy** and **New class code**. You see it in the Accounts tab under the name, with the same two buttons. **New class code** makes a new code at once; the old code stops working at once. Use it when a code was posted in public.
- A pending account has no class code, and a rejected one gets none. An account that is suspended (or rejected after its approval) keeps its code, but the simulators answer that its access is paused; after **Reactivate** the code works again (and a suspended account that had no code gets one), unless its stop day has come and its simulator fee is still not verified (see **Simulator fee: reminder and pause** below). The suspend question and the WhatsApp text say that the class code is paused too.
- A code is never both a class code and a student code: the database refuses it (two guard triggers on `reg_accounts` and `reg_students`).
- The simulators record each day of use of a class code in `reg_sim_use` with an empty `student_id`.
- **The simulator fee is USD 20 per school or club in all cases.** If the club registers students, it is deducted from its registration fees; if not, it is the price of simulator access. The club sees this on its Fees & payments tab, on the waiting screen before approval, and in the approval WhatsApp message.
- So the total of an approved or suspended school or club is never under USD 20: with no student, `Total to pay` is USD 20.00 (note "The simulator fee: no student registered yet."); with priced fees under USD 20, the line **Rest of the simulator fee** makes up the difference. Fees of USD 20 or more are unchanged (the USD 20 is part of them). A verified USD 20 then reads "Paid in full", not "Overpaid". Your Summary adds the same line to its totals. The organiser's own account with the fee waived counts no fee. Registrations that all wait for a price still read "To be announced".
- Until the last day to pay the fee (the day before its stop day: 6 days after approval, never before Sunday 3 January 2027), the Fees & payments tab names that day; once it has passed, or USD 20 or more is verified, the tab gives only the rule. See **Simulator fee: reminder and pause** below.

### Simulator fee: reminder and pause

- **The rule.** An approved school or club has 7 days to pay the simulator fee (USD 20): from the day of its approval (day 0) to its last day (day 6). From day 5 its portal shows an amber reminder above the tabs, with the last day and the day its codes are paused. From day 7 (the stop day), while less than USD 20 is verified for it (the payments you record included), its class code and its students' codes are paused: the simulators say "This code is paused for now. Your teacher can fix it." (never a word about money), and its portal shows a red notice.
- **No pause before Monday 4 January 2027.** A club approved by 28 December 2026 has until Sunday 3 January 2027. Its reminder still shows from its day 5: the clubs approved by 12 December (day 5 on 17 December) see it as soon as this change is live; those approved from 13 to 15 December see it from 18 to 20 December.
- **Only a verified payment counts.** A receipt that waits to be verified does not hold off the pause. So the reminder (portal and WhatsApp) tells the club that its codes are paused if its payment is not verified by its last day, and to send its receipt early; once its receipts make up the fee, its portal says in blue that they wait to be verified, with the same two days. **Verify the receipts of the last days before 00:00 (Beirut) on the stop day:** for every club approved by 28 December, the receipts of Saturday 2 and Sunday 3 January before Monday 4 January at 00:00.
- **To reopen the codes,** verify their receipt (Payments tab) or record the money they paid you (Accounts → **Record a payment**), until USD 20 or more is verified. There is nothing else to press: the codes work again the next time a simulator page is opened or the code is typed.
- **Accounts tab:** the fee line under the name says "not paid yet, last day …", or "receipt to verify by …" while a receipt that makes up the fee waits; from the stop day, "not paid, last day was … (codes paused)" or "receipt to verify (codes paused)". **Fee reminder**, next to **Record a payment**, is there for an approved club that has not paid and has no receipt waiting that makes up the fee: it opens WhatsApp with the reminder before the stop day, and with the "codes paused" text from the stop day.
- **Reactivate does not lift the fee pause.** From its stop day, a club you reactivate keeps its codes paused until USD 20 or more is verified, and the WhatsApp text after **Reactivate** says so. While the fee is not verified, the suspension text says that the codes also wait for it (before the stop day, with the last day and the stop day); the club's suspended screen says the same as a condition ("If the simulator fee … is not verified …"), since it cannot tell what is verified. Reactivated before its stop day, a club that has not paid gets its last day again in the text after **Reactivate**.
- **The dates do not move.** Approve and Reactivate keep a club's first dates, so it never gets 7 new days. The one exception is a club whose date is still not saved when its status changes again (its approval could not save it): the portal saves it then, but if that fails too (the server log says "simulator fee date not written" or "simulator fee date not checked"), the club gets 7 days from that second approval, or from its reactivation or next approval if you suspended or rejected it. While it is suspended without its date, the suspension text, its suspended screen and its fee line in the Accounts tab name no fee days.
- **Prices not set yet.** A club whose registrations all wait for a price reads in How to pay (Fees & payments tab) that the simulator fee is due by its last day (from its stop day: due now), unless what is verified or waiting to be verified (its receipts and the payments you record) already makes it up; the rest of the amount comes when you set the prices.
- Your own account (fee waived) is never paused. A suspended account stays paused as before, whatever it paid. If the portal cannot read a club's payments (a database error), its codes keep working.

### Verifying payments

- The **Payments** tab lists the **Payments to verify**, oldest first, each with its receipt. Compare the receipt with the bank, OMT or Whish statement, then **Verify payment**, or **Reject payment** with a note that tells the school what to send; the school sees the result and the note at once.
- Only verified payments count. On its Fees & payments tab, a school sees `Total to pay`, `Paid (verified)`, `Not verified yet` and `Left to pay` (or `Overpaid`); the Summary tab shows `Total due`, `Verified`, `Not verified yet` and `Still to receive` for each school.
- A category without a price shows "price to be announced" and is not counted in any total until you set its price.

### Payments received outside the portal

When a school or club pays you directly (cash in hand, or a transfer whose receipt they did not send through the portal), record the payment yourself: it then counts like a verified payment.

- **Set-up once**, in **Supabase → SQL Editor → New query:** on GitHub, open `supabase/payments-recorded.sql`, press **Copy raw file**, paste it into the editor → Run. Read the one row: `result` = `Recorded payments are ready`, `receipt_optional` = `true`, `guard` = `1`, `payments_locked` = `true`, `payments_policies` = `0` (`recorded_payments` is only for information). If one of these is different, tell the developer. The file also adds the table `reg_removed_payments`: the ids of the payments you remove (nothing else), so that they are never recorded again. Until this file has run, **Record the payment** answers that the database is not ready, and everything else works as before.
- **Accounts** tab → the row of the school or club (approved or suspended) → **Record a payment** → the amount, how they paid, the date and an optional note (they see it) → **Record the payment**. Then **Send on WhatsApp** to tell them. A pending account has no fees yet: approve it first.
- If the club already sent a receipt for the same money, verify that receipt in the Payments tab instead: the window says when a receipt of theirs is waiting.
- **A receipt you rejected** keeps asking them, on their portal, to send it again until they send a new receipt, until nothing is left to pay, or until you record that money: a payment whose note holds the transfer or receipt number on that receipt; one you recorded before they sent it, with its amount and its method or date (the receipt was a copy of it); or payments you record after they sent it that reach its amount. A payment whose note has another transfer number (5 digits or more) of the same kind of transfer is another transfer: it is not a copy, nor that money if it was paid before they sent the receipt. Each payment you record answers one receipt only. Those that fit a receipt (the number on it in their note, or its amount) answer as many receipts as possible; when a payment could answer several, it goes first to the receipt whose number its note holds, one of its amount before another (a club may send several transfers from one Whish or OMT number), then to one of its method and date, then of its method, then of its date; between receipts it fits as closely, to a copy of it they sent after you recorded it (of its amount, and of its method or dated as one of its copies; most often you rejected it as already recorded) before one they sent earlier, else to the oldest one. Then each receipt still asked for, from the oldest, takes the oldest payments left that you recorded after it was sent, until they reach its amount. So when a club pays several rejected receipts in parts, a later one may still be asked for although you recorded its money (two receipts of USD 241, then cash of USD 141, 141, 100 and 100 recorded in that order: only the first is answered): tell them on WhatsApp. Do not write the number on a receipt in the note of a part of its money: that part alone would answer the receipt, and its other parts could then answer another of their rejected receipts whose money did not come. Copies of one receipt that you rejected are answered as one (two copies you verify both count): the same amount and method, with the same number on the same date, or the same number of 5 digits or more when one copy is dated the day it was sent (the date the form starts on). So when a club pays you in cash for a receipt you rejected, record the cash, before or after the rejection.
- **Count each money once.** Each receipt you verify counts, also a copy of one you verified, and so does each payment you record: verify at most one receipt per money, and none for money you recorded. A club cannot correct a receipt it sent, so it often sends it again at once with the right amount. When the amount typed on a receipt is not that of its money (its picture may show the right one), whatever the review window says: **if you recorded that money,** reject it asking for the right amount (as the review window's example does), then reject the receipt they send again as already recorded; **if you verified another receipt of that money, or one they sent has its right amount,** verify that one and reject this one as sent twice, without asking for it again (for example "Sent twice: your receipt of USD 120.50 is verified. Nothing more to send."); **otherwise,** reject it asking for the right amount and do not record that money (recorded, it may answer another of their rejected receipts instead), then verify the receipt they send again, also when the window says it has the same reference or amount as another payment of theirs you recorded (a club may send several transfers from one Whish or OMT number). **In each case, tell them on WhatsApp too:** their portal may keep asking for a receipt you rejected (a receipt they sent before your rejection does not answer it), or stop asking for it before they send it again (when they send another receipt, or when you record, before or after rejecting it, other payments of theirs whose note holds the number on it or that reach the amount typed on it).
- **If they still send a receipt for money you already recorded,** the review window says "Possible duplicate: same amount as the payment you recorded on …" (or "same amount and date"), or "Same reference as the payment you recorded on …" when their receipt has the transfer or receipt number you noted. Reject it with a note (for example "Already recorded: paid in cash"): it is not counted twice. But when the amount typed on it is not that of the payment you recorded for that money, the window may name another payment of theirs (of the amount typed on it, or whose note holds the number on it) or say nothing, and rejected as already recorded it may still be asked for: reject it asking for the right amount instead, then the receipt they send again as already recorded (see "Count each money once" above). The WhatsApp text after recording tells them that no receipt is needed.
- **Transfer numbers:** when you record a transfer, write its number in the note. Numbers compare without spaces, dashes or capitals; a number of 5 digits or more by its digits, also inside a longer note ("OMT 012 3456 received at the office" is "Ref: 0123456"); a shorter one with its letters ("TRX-4411" is "trx 4411" but not "4411"). A date, a year or an amount in a note (18/11/2026, 2026, USD 120.50, 1,800,000 LBP) is not a number, nor are small figures apart from it ("team 3", "2 students").
- The window cannot be closed while it saves. If the connection drops, or nothing answers within 30 seconds, it says so: press **Record the payment** again, in that window or in a new one for that club: the payment is never recorded twice. A new window tells you at the top when the first press was saved: record a payment there only if they paid you again (after reloading the whole page, look in the Payments tab first). If the first press had already saved it, a change you made in between is not saved, and an amber notice says so: remove that payment and record it again if it is wrong.
- The payment is **verified at once** and counts in your Summary and in the Payments tab ("Recorded by you"). An approved club sees it at once on its Fees & payments tab, with "Recorded by MakeX Lebanon" in place of the receipt. A suspended club sees it once you press **Reactivate**: recording a payment does not reactivate an account.
- Under the name of each approved or suspended account, the Accounts tab shows its **simulator fee**: paid once USD 20 or more is verified (recorded payments included), a receipt to verify, or not paid yet with the last day.
- Recorded by mistake? **Payments** tab → **All payments** → **Remove** on that row, then record the right one. A removed payment is never recorded again, not even by a press of the record window that was still on its way (if such a press fails just after it brought it back, the payment is removed again as soon as your page or the club's lists the payments). Only a payment you recorded can be removed; a payment that a school sent is rejected with a note, as before.

### Correcting a school's details

Supabase → Table Editor → `reg_accounts`. Phones are stored as digits with an optional leading `+` (`+9613123456`), e-mails in lower case, names without spaces at either end; the database refuses other forms.

Example: a school's WhatsApp number changed to 03 987 654. Find its row (filter `username`), double-click the `phone` cell, type `+9613987654` (no spaces), press Enter, then **Save**. To change an e-mail, type it in lower case (`office@example.com`).

### Age exceptions

Widen the category's ages (Categories & prices → Edit), add the student, then put the ages back. Students already registered are not checked again. A school's open page picks up the new ages by itself (when the Add form opens, when the age is refused, and when the person comes back to the tab); if the school still sees the old range, ask them to reload the page.

### Privacy and security

- All data goes through the server with the service role key; RLS is on with no policies on the `reg_` tables; the receipts bucket is private, with a guard policy and 2-minute links.
- Passwords are hashed with scrypt; sessions are HttpOnly cookies (schools 7 days, organiser 12 hours); organiser sessions end when `REGISTRATION_ADMIN_PASSWORD` changes.
- The pages and answers of this section can't be shown inside a frame on another site (`X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'`, set in `next.config.ts`).
- **This section shares its web address with the rest of the portal.** Until the legacy `/admin` print page is fixed, log out of `/registration/admin` before using `/admin`, or use a separate browser profile for `/admin`.
- The old `/admin` uses a different variable, `ADMIN_PASSWORD`, with weaker limits; it cannot open `/registration/admin`.
- Never create views, functions or policies on the `reg_` tables, and never turn on Realtime for them. The one exception is the guard function `reg_sim_code_not_shared` and its two triggers, made by `supabase/simulator-class-code.sql` (a code is never both a class code and a student code); it cannot be called through the API.
- Log-in is rate-limited: 10 wrong school passwords per username and 30 per IP address in 15 minutes, 5 wrong organiser passwords per IP address in 15 minutes, and 10 sign-ups per IP address and 60 in all per hour. The trade-off: someone who knows a username can keep that school locked out for 15 minutes at a time; **Reset password** clears the lock. To lift every lock at once: `DELETE FROM public.reg_login_attempts;` (or only some scopes, for example `WHERE scope = 'admin_ip'`).
- `reg_login_attempts` also holds short-lived receipt slots (scope `account`) while receipts are uploaded; deleting them is harmless.
- Keep the database time zone at UTC (the Supabase default). **Project Settings → Data API → Max rows** may stay at its default of 1000: the lists are read page by page, so a lower value only means more requests.
- Under a flood of sign-ups or log-ins: Vercel → Firewall → turn on Attack Challenge Mode, then `DELETE FROM public.reg_login_attempts WHERE scope IN ('signup_ip', 'signup_all');`.
- If a school always gets "Please log in." right after logging in, someone planted a second cookie with the same name in its browser (two cookies of one name count as no session): clear the site's cookies in that browser, then log in again.

### Data retention

- At the end of the season (default 31 March 2028), run in the SQL editor:
  `BEGIN; DELETE FROM public.reg_sessions; DELETE FROM public.reg_login_attempts; DELETE FROM public.reg_payments; DELETE FROM public.reg_students; DELETE FROM public.reg_accounts; COMMIT;`
- Then Storage → `registration-receipts` → Empty bucket (deleting rows of `storage.objects` in SQL does not delete the files).
- Then delete the exported Excel files.
- When a parent asks for deletion during the season: remove the student in the organiser's Students tab.

### For developers

- `npm test` runs the tests without Supabase. If tsx fails with `EADDRINUSE`, set a short `TMPDIR` (its IPC socket path is too long).
- Demo mode: `REGISTRATION_DEMO_STORE=memory` keeps everything in memory (lost on restart). Use it only with `next build`, then `next start -H 127.0.0.1`, on a local copy: off Vercel the per-IP limits trust the client's `X-Real-IP` and `X-Forwarded-For` headers, so the demo server must not be reachable from other machines. Demo mode is refused on Vercel and next to `SUPABASE_SERVICE_ROLE_KEY`, and the organiser log-in still needs a `REGISTRATION_ADMIN_PASSWORD` (make a random one for the session).
- The SQL check on a local Postgres 16: in a new database run `supabase/tests/supabase-stub.sql`, then `supabase/registration-2027.sql` twice, then `UPDATE public.reg_categories SET price_cents = 5000 WHERE code = 'drone'` and `UPDATE storage.buckets SET public = true WHERE id = 'registration-receipts'`, then `supabase/registration-2027.sql` a third time, then `supabase/simulator-signup.sql` twice, then `supabase/simulator-class-code.sql` twice, then `supabase/payments-recorded.sql` twice, then `supabase/tests/registration-2027.checks.sql`, `supabase/tests/simulator-signup.checks.sql`, `supabase/tests/simulator-class-code.checks.sql` and `supabase/tests/payments-recorded.checks.sql`, all with `psql -v ON_ERROR_STOP=1`. Each run of the registration file prints `Registration 2027 is ready | 10 | f | 1 | 0`, each run of the simulator file starts with `Simulator sign-up is ready`, each run of the class code file starts with `Class codes are ready` (then `approved_without_class_code` 0, `codes_shared_with_students` 0, `guards` 2), each run of the recorded payments file prints `Recorded payments are ready | t | 1 | t | 0 | 0`, and the checks end with `all checks passed`, `all simulator checks passed`, `all class code checks passed` and `all recorded payment checks passed`.
- Robustness: the tests run the routes on a memory store without class codes (`resetDemoStore({ classCodes: false })`), as a database where `supabase/simulator-class-code.sql` has not run yet; log-in, dashboards and the simulator check must answer as before. In the same way, `resetDemoStore({ recordedPayments: false })` is a database where `supabase/payments-recorded.sql` has not run: **Record the payment** answers 503 with the file to run, and payments sent by schools are sent and reviewed as before.
