import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PasswordInput } from './password-input';

describe('PasswordInput', () => {
  it('toggles visibility without losing the entered value', () => {
    render(<PasswordInput aria-label="Mật khẩu" value="secret123" readOnly />);

    const input = screen.getByLabelText('Mật khẩu');
    expect(input).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Hiện ký tự' }));

    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveValue('secret123');
    expect(screen.getByRole('button', { name: 'Ẩn ký tự' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
