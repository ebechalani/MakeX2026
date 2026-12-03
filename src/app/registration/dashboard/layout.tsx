import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Only the title of this screen ("Your registration · Registration 2027 · MakeX Lebanon"): the page is a client component and
// cannot export metadata itself (final review, finding 11).
export const metadata: Metadata = { title: 'Your registration' };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return children;
}
