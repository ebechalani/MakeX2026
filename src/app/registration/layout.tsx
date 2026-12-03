import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

// The section's frame: its title, a viewport that allows zoom on these form pages (the root layout turns zoom off),
// and the dark background behind every page.

// Each screen names itself in front of the section's name (final review, finding 11): the client pages cannot export
// metadata, so signup/, login/, dashboard/ and admin/ each have a small layout.tsx that only sets the title.
export const metadata: Metadata = {
  title: { default: 'Registration 2027 · MakeX Lebanon', template: '%s · Registration 2027 · MakeX Lebanon' },
  description: 'Schools and clubs register their students for MakeX Lebanon 2027.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 5, userScalable: true };

export default function RegistrationLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen bg-[#0a0f1e] text-slate-100">{children}</div>;
}
