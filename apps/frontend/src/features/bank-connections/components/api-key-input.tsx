import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ApiKeyInput({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [showApiKey, setShowApiKey] = useState(false);

  return (
    <div className="space-y-2">
      <Label htmlFor="casso-api-key">Mã kết nối Casso Flow</Label>
      <div className="relative">
        <Input
          id="casso-api-key"
          name="cassoApiKey"
          type={showApiKey ? 'text' : 'password'}
          placeholder="AK_CS.****"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          // `h-11` rather than the shared `Input` default `h-9`: this field is
          // the only control on the onboarding step, and the tap-target
          // invariant asserts 44px.
          className="h-11 pr-11"
        />
        <button
          type="button"
          onClick={() => setShowApiKey((current) => !current)}
          aria-label={showApiKey ? 'Ẩn mã kết nối' : 'Hiện mã kết nối'}
          aria-pressed={showApiKey}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-md text-muted-foreground transition-[color,transform] duration-150 ease-out motion-reduce:transition-none pointer-hover:hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {showApiKey ? (
            <EyeOff className="size-4" aria-hidden="true" />
          ) : (
            <Eye className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Bạn có thể xem cách lấy mã kết nối (API Key) tại{' '}
        <a
          href="https://developer.casso.vn/v1/auth-code/tao-authorization-code-thu-cong"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-sm text-primary font-medium pointer-hover:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          hướng dẫn lấy mã kết nối
        </a>
        .
      </p>
    </div>
  );
}
