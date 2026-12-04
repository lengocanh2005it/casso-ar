import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Table, TableHead, TableHeader, TableRow } from './table';

describe('TableHead', () => {
  it('defaults undefined scope to a column and preserves an explicit row scope', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope={undefined}>Khách hàng</TableHead>
            <TableHead scope="row">Tổng</TableHead>
          </TableRow>
        </TableHeader>
      </Table>,
    );
    expect(screen.getByText('Khách hàng')).toHaveAttribute('scope', 'col');
    expect(screen.getByText('Tổng')).toHaveAttribute('scope', 'row');
  });
});
