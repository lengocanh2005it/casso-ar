import { useRef } from 'react';
import { Input } from '@/components/ui/input';

interface OtpInputProps {
  length?: number;
  value: string;
  onChange: (value: string) => void;
}

export function OtpInput({ length = 6, value, onChange }: OtpInputProps) {
  // `size-11` per field: 44px is the tap-target floor the auth viewport
  // suite asserts. The fields flex (`flex-1 basis-11 max-w-11`) so the row
  // still fits the narrowest auth card instead of pushing the page wider
  // than the viewport below ~360px; at 44px each they stay capped.
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  function handleChange(index: number, digit: string) {
    if (!/^\d?$/.test(digit)) return;
    const newValue = value.split('');
    newValue[index] = digit;
    onChange(newValue.join(''));
    if (digit && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent) {
    if (e.key === 'Backspace' && !value[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  return (
    // Six 44px fields and 2px gaps fit the 278px content of a 360px dialog.
    <div className="flex gap-0.5 min-[375px]:gap-1">
      {Array.from({ length }, (_, i) => (
        <Input
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length OTP input, never reorders
          key={i}
          ref={(el) => {
            inputRefs.current[i] = el;
          }}
          type="text"
          name={i === 0 ? 'otp-code' : undefined}
          aria-label={`Chữ số ${i + 1} trong mã OTP`}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          spellCheck={false}
          maxLength={1}
          value={value[i] ?? ''}
          onChange={(e) => handleChange(i, e.target.value)}
          onPaste={(event) => {
            if (i !== 0) return;
            const pasted = event.clipboardData
              .getData('text')
              .replace(/\D/g, '')
              .slice(0, length);
            if (!pasted) return;
            event.preventDefault();
            onChange(pasted);
            inputRefs.current[Math.min(pasted.length, length) - 1]?.focus();
          }}
          onKeyDown={(e) => handleKeyDown(i, e)}
          className="h-11 min-w-0 flex-1 basis-11 max-w-11 text-center text-lg"
        />
      ))}
    </div>
  );
}
