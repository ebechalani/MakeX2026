import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Only the title of this screen ("Log in · Registration 2027 · MakeX Lebanon"): the page is a client component and
// cannot export metadata itself (final review, finding 11).
export const metadata: Metadata = { title: 'Log in' };

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
