'use client';

// The scrolling frame of every registration table (phones review, finding 6). A client file: it measures itself, and
// ui.tsx has no hooks because the landing page, a server component, imports it.
// - It is a region named after the table, so a screen reader can find each table by its name.
// - While the table is wider than the frame (on a phone), a line above it says that it scrolls sideways, because touch
//   screens show no scrollbar, and the frame takes the keyboard focus, so the arrow keys scroll it (axe
//   scrollable-region-focusable). When the table fits, it is no extra Tab stop.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cls } from './ui';

export const SCROLL_HINT = 'Scroll sideways to see all columns.';

/** True when the content is wider than the frame; one pixel is allowed for rounding. */
export function isWiderThanFrame(frame: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'>): boolean {
  return frame.clientWidth > 0 && frame.scrollWidth > frame.clientWidth + 1;
}

export function TableFrame({ label, wideOnly = false, children }: {
  /** The name of the table, read by a screen reader ("Accounts", "Payments to review"). */
  label: string;
  /** Hidden below sm, where the page shows the same rows as cards. */
  wideOnly?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const hintId = useId();

  useEffect(() => {
    const frame = ref.current;
    if (frame === null || typeof ResizeObserver === 'undefined') return;
    const check = () => setWide(isWiderThanFrame(frame));
    check();
    const observer = new ResizeObserver(check);
    observer.observe(frame);
    if (frame.firstElementChild !== null) observer.observe(frame.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {wide && <p id={hintId} className="text-xs text-white/60">{SCROLL_HINT}</p>}
      <div
        ref={ref}
        className={`${cls.tableWrap} focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400${wideOnly ? ' hidden sm:block' : ''}`}
        role="region"
        aria-label={label}
        tabIndex={wide ? 0 : undefined}
        aria-describedby={wide ? hintId : undefined}
      >
        {children}
      </div>
    </>
  );
}
