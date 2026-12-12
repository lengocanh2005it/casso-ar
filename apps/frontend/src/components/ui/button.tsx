import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type * as React from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[background-color,border-color,box-shadow,color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:min-w-11',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-card pointer-hover:hover:bg-primary pointer-hover:hover:shadow-card',
        destructive:
          'bg-destructive text-destructive-foreground shadow-card pointer-hover:hover:bg-destructive/90',
        outline:
          'border border-input bg-background shadow-card pointer-hover:hover:bg-accent pointer-hover:hover:text-accent-foreground',
        secondary:
          'bg-secondary text-secondary-foreground shadow-card pointer-hover:hover:bg-secondary/80',
        ghost:
          'pointer-hover:hover:bg-accent pointer-hover:hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 pointer-hover:hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-10 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
