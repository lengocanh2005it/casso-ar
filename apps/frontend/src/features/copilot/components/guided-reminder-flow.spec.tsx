import { DraftLanguage, DraftTone } from '@casso-ar/shared-types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuidedReminderFlow } from './guided-reminder-flow';

const { createGuidedDraft } = vi.hoisted(() => ({
  createGuidedDraft: vi.fn().mockResolvedValue({}),
}));

vi.mock('../api/copilot-guided-api', () => ({
  createGuidedDraft,
  recordGuidedEvent: vi.fn().mockResolvedValue({}),
  useGuidedCustomers: () => ({
    data: { items: [{ id: 'c-1', name: 'Tâm An', email: 'a@b.vn' }], total: 1 },
  }),
  useGuidedReceivables: () => ({
    data: {
      items: [{ id: 'r-1', invoiceNumber: 'HD-1', remainingAmount: 1000 }],
      total: 1,
    },
  }),
}));

describe('GuidedReminderFlow organization defaults (#583)', () => {
  beforeEach(() => createGuidedDraft.mockClear());

  it('stops marking a field as the organization default once the user picks it', async () => {
    render(
      <GuidedReminderFlow
        conversationId="conversation-1"
        defaultTone={DraftTone.FIRM}
        defaultLanguage={DraftLanguage.EN}
        organizationDefaultFields={['tone', 'language']}
        onComplete={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Tâm An/ }));
    fireEvent.click(screen.getByRole('button', { name: /HD-1/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Giọng điệu' }), {
      target: { value: 'POLITE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xem bản nháp' }));

    await waitFor(() =>
      expect(createGuidedDraft).toHaveBeenCalledWith(
        'conversation-1',
        expect.objectContaining({
          tone: 'POLITE',
          language: 'EN',
          organizationDefaultFields: ['language'],
        }),
      ),
    );
  });
});
