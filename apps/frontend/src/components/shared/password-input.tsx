import { Eye, EyeOff } from 'lucide-react';
import { type ComponentProps, useState } from 'react';
import { TooltipLabel } from '@/components/shared/tooltip-label';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export function PasswordInput({
  className,
  ...props
}: ComponentProps<typeof Input>) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? 'text' : 'password'}
        className={cn('pr-12', className)}
      />
      <TooltipLabel label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={visible ? 'Ẩn ký tự' : 'Hiện ký tự'}
          aria-pressed={visible}
          className="absolute top-1/2 right-1 size-11 -translate-y-1/2"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
      </TooltipLabel>
    </div>
  );
}
