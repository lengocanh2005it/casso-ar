import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DraftRegenerationDiff } from './draft-regeneration-diff';

describe('DraftRegenerationDiff', () => {
  it('marks removed and added text with theme tokens, not raw palette colors', () => {
    const { container } = render(
      <DraftRegenerationDiff
        baselineSubject="Nhắc thanh toán HD-1"
        baselineBodyText="Kính gửi Anh, hạn 20/12."
        proposalSubject="Nhắc thanh toán HD-1"
        proposalBodyText="Kính gửi Anh, hạn 25/12."
      />,
    );

    const spans = [...container.querySelectorAll('span[class]')].map(
      (span) => span.className,
    );
    // red-500/emerald-500 are fixed values; the app's destructive/success
    // tokens follow the theme and keep their contrast in dark mode.
    expect(spans.some((name) => name.includes('bg-destructive/10'))).toBe(true);
    expect(spans.some((name) => name.includes('bg-success/10'))).toBe(true);
    expect(spans.join(' ')).not.toMatch(/bg-(red|emerald)-500/);
  });
});
