'use client';

// "Copy": puts a text on the clipboard (payment details; the organiser's new password). When the browser refuses,
// the person is asked to select the text instead.
import { useEffect, useRef, useState } from 'react';
import { cls } from './ui';

export default function CopyButton({ text }: { text: string }) {
  const [message, setMessage] = useState<'Copied.' | 'Select the text and copy it.' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  async function copy() {
    if (timer.current !== null) clearTimeout(timer.current);
    try {
      if (!navigator.clipboard) throw new Error('no clipboard');
      await navigator.clipboard.writeText(text);
      setMessage('Copied.');
      timer.current = setTimeout(() => setMessage(null), 2000);
    } catch {
      setMessage('Select the text and copy it.');
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void copy()} className={cls.btnRow}>Copy</button>
      {message && <span role="status" className="text-xs text-white/60">{message}</span>}
    </span>
  );
}
