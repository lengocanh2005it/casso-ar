import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { CopilotEntityLinks } from './copilot-entity-links';

const { mockUseAuth } = vi.hoisted(() => ({
  mockUseAuth: vi.fn(() => ({ user: { role: 'OWNER' } })),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderLinks(
  references: Parameters<typeof CopilotEntityLinks>[0]['references'],
) {
  return render(
    <MemoryRouter>
      <CopilotEntityLinks references={references} />
    </MemoryRouter>,
  );
}

const references = [
  { type: 'RECEIVABLE' as const, id: 'rec-1', label: 'HD-001' },
  { type: 'CUSTOMER' as const, id: 'cus-1', label: 'An Phát' },
  {
    type: 'EXCEPTION_QUEUE' as const,
    id: 'bt-1',
    label: 'Chuyển khoản 5.000.000',
  },
];

describe('CopilotEntityLinks', () => {
  it('links each reference to its screen with a readable label, never the raw id', () => {
    mockUseAuth.mockReturnValue({ user: { role: 'OWNER' } });
    renderLinks(references);

    expect(screen.getByRole('link', { name: /HD-001/ })).toHaveAttribute(
      'href',
      '/receivables/rec-1',
    );
    expect(screen.getByRole('link', { name: /An Phát/ })).toHaveAttribute(
      'href',
      '/customers/cus-1',
    );
    expect(
      screen.getByRole('link', { name: /Chuyển khoản 5.000.000/ }),
    ).toHaveAttribute('href', '/exceptions');
    expect(screen.queryByText('rec-1')).not.toBeInTheDocument();
  });

  it('hides the Exception Queue link when the role cannot view that screen', () => {
    mockUseAuth.mockReturnValue({ user: { role: 'VIEWER' } });
    renderLinks(references);

    expect(
      screen.queryByRole('link', { name: /Chuyển khoản/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /HD-001/ })).toBeInTheDocument();
  });

  it('renders nothing for an empty reference list', () => {
    mockUseAuth.mockReturnValue({ user: { role: 'OWNER' } });
    const { container } = renderLinks([]);

    expect(container).toBeEmptyDOMElement();
  });
});
