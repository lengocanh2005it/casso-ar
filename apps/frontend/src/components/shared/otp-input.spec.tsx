import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OtpInput } from './otp-input';

describe('OtpInput', () => {
  it('gives each digit field an accessible name', () => {
    render(<OtpInput value="" onChange={() => undefined} />);

    for (let index = 1; index <= 6; index += 1) {
      expect(
        screen.getByRole('textbox', {
          name: `Chữ số ${index} trong mã OTP`,
        }),
      ).toBeVisible();
    }
  });

  it('accepts a complete code pasted into the first field', () => {
    let value = '';
    render(<OtpInput value={value} onChange={(next) => (value = next)} />);

    fireEvent.paste(
      screen.getByRole('textbox', { name: 'Chữ số 1 trong mã OTP' }),
      {
        clipboardData: {
          getData: () => '48-29 13',
        },
      },
    );

    expect(value).toBe('482913');
  });
});
