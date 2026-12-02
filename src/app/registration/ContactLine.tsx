'use client';

// "Contact MakeX Lebanon: …" with the organiser's contact text (D19). Pages that have the dashboard data pass it;
// the public pages let it read route 24 once. Nothing is shown while the text is empty or could not be read.
import { useEffect, useState } from 'react';
import type { PublicInfo } from '@/lib/registration/types';
import { api } from './request';
import { cls } from './ui';

export default function ContactLine({ contact, lead }: { contact?: string; lead?: string }) {
  const [fetched, setFetched] = useState('');

  useEffect(() => {
    if (contact !== undefined) return;
    let alive = true;
    void api<PublicInfo>('/api/registration/info').then((r) => {
      if (alive && r.ok && r.data !== null && typeof r.data.contact_details === 'string') setFetched(r.data.contact_details);
    });
    return () => {
      alive = false;
    };
  }, [contact]);

  const text = (contact ?? fetched).trim();
  if (text === '') return null;
  return <p className={`${cls.muted} whitespace-pre-line break-words`}>{`${lead ?? 'Contact MakeX Lebanon'}: ${text}`}</p>;
}
