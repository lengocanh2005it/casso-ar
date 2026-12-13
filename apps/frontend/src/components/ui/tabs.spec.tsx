import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

describe('TabsTrigger', () => {
  it('keeps the inactive label readable on a light card', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Đang chọn</TabsTrigger>
          <TabsTrigger value="b">Chưa chọn</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    const inactive = screen.getByRole('tab', { name: 'Chưa chọn' });

    // text-foreground/60 measures 4.37 against a white card at 14px — just
    // under the 4.5 WCAG AA floor. /70 clears it at 6.11.
    expect(inactive.className).toMatch(/text-foreground\/70/);
    expect(inactive.className).not.toMatch(/text-foreground\/60/);
  });

  it('keeps tab targets at least 36px tall on desktop widths', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Đang chọn</TabsTrigger>
          <TabsTrigger value="b">Chưa chọn</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    expect(screen.getByRole('tablist').className).toMatch(/tabs:h-11/);
    expect(screen.getByRole('tab', { name: 'Chưa chọn' }).className).toMatch(
      /(^|\s)min-h-9(\s|$)/,
    );
  });

  it('fades the active panel in instead of swapping it abruptly', () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">Đang chọn</TabsTrigger>
          <TabsTrigger value="b">Chưa chọn</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Nội dung A</TabsContent>
        <TabsContent value="b">Nội dung B</TabsContent>
      </Tabs>,
    );

    expect(screen.getByText('Nội dung A').className).toMatch(
      /data-\[state=active\]:animate-fade-up/,
    );
  });
});
