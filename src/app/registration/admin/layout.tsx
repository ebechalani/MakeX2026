import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Only the title of this screen ("Organiser · Registration 2027 · MakeX Lebanon"): the page is a client component and
// cannot export metadata itself (final review, finding 11).
export const metadata: Metadata = { title: 'Organiser' };

export default function OrganiserLayout({ children }: { children: ReactNode }) {
  return children;
}
