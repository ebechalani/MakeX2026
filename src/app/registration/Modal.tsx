'use client';

// The dialog of the registration pages, on the native <dialog> element opened with showModal() (a client file: it needs
// hooks, and ui.tsx has none because the landing page, a server component, imports it).
// - The page behind is inert while it is open, so Tab and a screen reader stay inside.
// - Escape closes it wherever the focus is (the browser's cancel event).
// - When it closes, the focus goes back to the button that opened it (or, for a dialog that opened from another dialog,
//   for example the next payment to review, to the button that opened the first one).
// It closes only with its Close button, a Cancel or Done button inside, or Escape: a tap on the dark backdrop does
// nothing, so a half-filled form is never lost. While `busy` (a window that must see its answer, such as Record a payment),
// the Close button is disabled and Escape does nothing; when the browser closes it all the same (a second Escape that it
// no longer lets the page cancel), the page is told, as always, so that what it shows stays in step.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cls } from './ui';

/** The button that opened each open dialog, so that a dialog opened from inside another one can hand it on. */
const openers = new WeakMap<HTMLDialogElement, HTMLElement>();

/**
 * The element to focus when a dialog closes: the focused element now or, when a dialog opens while another one is still
 * open (it replaces it, as the next payment to review does), the opener of that one. This does not depend on where the
 * focus is, which can be on a button that has just been disabled.
 */
function openerNow(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const open = document.querySelector('dialog[open]');
  const handedOn = open instanceof HTMLDialogElement ? openers.get(open) : undefined;
  if (handedOn) return handedOn;
  return document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

export function Modal({ title, onClose, wide = false, busy = false, children }: {
  title: string; onClose: () => void; wide?: boolean; busy?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [opener] = useState(openerNow); // read while rendering, before anything inside the dialog takes the focus
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  const closing = useRef(false);

  useLayoutEffect(() => {
    closeRef.current = onClose;
    busyRef.current = busy;
  });

  useLayoutEffect(() => {
    const d = ref.current;
    if (!d) return;
    // A field with autoFocus took the focus while the dialog was drawn (the panel is displayed before it opens, so that it
    // can). showModal() moves the focus to the first control; give it back to that field.
    const wanted = d.contains(document.activeElement) && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closing.current = false;
    if (!d.open) d.showModal();
    if (opener) openers.set(d, opener);
    wanted?.focus();
    return () => {
      closing.current = true;
      if (d.open) d.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [opener]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault(); // the page decides: it unmounts the dialog in onClose
        if (!busyRef.current) closeRef.current();
      }}
      onClose={(e) => {
        // Closed by the browser itself (for example a second Escape that the browser no longer lets the page cancel):
        // tell the page, so that what it shows stays in step. A close event that arrives while the dialog is open again
        // is stale: React's development mode runs the effect twice, closing and reopening the dialog.
        if (!closing.current && !e.currentTarget.open) closeRef.current();
      }}
      className={wide ? cls.modalPanelWide : cls.modalPanel}
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <h2 className={`${cls.h2} min-w-0 break-words`}>{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} disabled={busy}
          className="-mr-3 -mt-2 grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-xl leading-none text-white/60 hover:bg-white/10 hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white/60">
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
