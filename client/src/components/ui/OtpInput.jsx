import { useRef } from 'react';
import { cn } from '@/utils/cn.js';

/**
 * One box per digit. Handles typing, backspace, arrow keys, paste and SMS/email
 * autofill (the first box accepts a whole code). Empty positions are stored as
 * spaces so deleting a middle digit doesn't shift the rest.
 */
export default function OtpInput({ value = '', onChange, length = 6, error, disabled, autoFocus, idPrefix = 'otp', describedBy }) {
  const refs = useRef([]);
  const digits = value.padEnd(length, ' ').slice(0, length).split('');

  const focus = (index) => {
    const target = refs.current[Math.max(0, Math.min(index, length - 1))];
    target?.focus();
    target?.select();
  };

  const write = (nextDigits) => onChange(nextDigits.join('').replace(/\s+$/, ''));

  const fillFrom = (index, text) => {
    const incoming = text.replace(/\D/g, '').slice(0, length - index).split('');
    if (!incoming.length) return;
    const next = [...digits];
    incoming.forEach((digit, offset) => {
      next[index + offset] = digit;
    });
    write(next);
    focus(index + incoming.length);
  };

  const handleChange = (index) => (event) => {
    const raw = event.target.value.replace(/\D/g, '');
    if (raw.length > 1) {
      fillFrom(index, raw);
      return;
    }
    const next = [...digits];
    next[index] = raw || ' ';
    write(next);
    if (raw && index < length - 1) focus(index + 1);
  };

  const handleKeyDown = (index) => (event) => {
    if (event.key === 'Backspace' && digits[index] === ' ' && index > 0) {
      event.preventDefault();
      const next = [...digits];
      next[index - 1] = ' ';
      write(next);
      focus(index - 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      focus(index + 1);
    }
  };

  const handlePaste = (index) => (event) => {
    event.preventDefault();
    fillFrom(index, event.clipboardData.getData('text'));
  };

  return (
    <div className="flex justify-between gap-2 sm:gap-3" role="group" aria-label="Verification code">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node;
          }}
          id={index === 0 ? idPrefix : `${idPrefix}-${index}`}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={index === 0 ? length : 1}
          value={digit.trim()}
          onChange={handleChange(index)}
          onKeyDown={handleKeyDown(index)}
          onPaste={handlePaste(index)}
          onFocus={(event) => event.target.select()}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          aria-label={`Digit ${index + 1} of ${length}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'h-12 w-full min-w-0 rounded-xl border bg-white text-center text-xl font-semibold tabular-nums text-slate-900 shadow-xs transition sm:h-14 sm:text-2xl',
            'focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:bg-slate-50',
            error ? 'border-red-400' : 'border-slate-300',
          )}
        />
      ))}
    </div>
  );
}
