import Link from 'next/link';
import ContactLine from './ContactLine';
import { Notice, cls } from './ui';

// The public landing of Registration 2027 (design 5.3.1): a server component without data. The organiser's page is
// not linked here; the README gives its address.

// (step 3 is its title alone, at the organiser's request: the ways to pay are shown after login, in Fees & payments)
const STEPS: { title: string; text?: string }[] = [
  { title: '1. Create your account', text: 'Fill in the form with your school or club details. MakeX Lebanon approves new accounts.' },
  { title: '2. Register your students', text: 'Add each student to a category that fits their age.' },
  { title: '3. Pay and send the receipt' },
];

export default function RegistrationLanding() {
  return (
    <main className={cls.authPage}>
      <div className="w-full max-w-3xl space-y-6">
        <div className="space-y-3">
          <p className="text-blue-400 text-sm font-semibold">MakeX Lebanon · Season 2027</p>
          <h1 className="text-4xl sm:text-5xl font-black text-white">Registration 2027</h1>
          <p className="text-base text-slate-300">
            Schools and clubs: create your account, register your students in each category, see the amount to pay and send your
            payment receipts.
          </p>
        </div>

        <Notice tone="info">New for Season 2027: your 2026 academy username and password do not work here. Create a new account.</Notice>

        <div className="grid sm:grid-cols-3 gap-4">
          {STEPS.map((s) => (
            <div key={s.title} className={cls.card}>
              <h2 className="font-semibold text-white">{s.title}</h2>
              {s.text && <p className="mt-2 text-sm text-white/60">{s.text}</p>}
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-3">
          <Link href="/registration/signup" className={cls.btnPrimary}>Create an account</Link>
          <Link href="/registration/login" className={cls.btnSecondary}>Log in</Link>
        </div>

        <ContactLine />

        <div>
          <Link href="/" className={cls.backLink}>← Back to home</Link>
        </div>
      </div>
    </main>
  );
}
