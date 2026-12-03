'use client';

// A password field with a Show / Hide button inside its right edge (design 5.2). The parent passes the look
// (cls.authInput or cls.input), id, value and onChange. Shown as text, the value must not be changed by the phone's
// keyboard, hence no capitals, correction or spell check.
import { useState, type InputHTMLAttributes } from 'react';

type PasswordInputProps = InputHTMLAttributes<HTMLInputElement> & { autoComplete: 'new-password' | 'current-password' };

export default function PasswordInput({ style, ...props }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={shown ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        style={{ ...style, paddingRight: '4.25rem' }}
      />
      <button
        type="button"
        aria-pressed={shown}
        aria-label={shown ? 'Hide password' : 'Show password'}
        onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex items-center rounded-r-xl px-3 text-xs font-semibold text-white/60 hover:text-white transition-colors"
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}
