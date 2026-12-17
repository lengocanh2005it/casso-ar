import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { openRoute } from './layout-invariants';

// Whole-app accessibility audit with axe. The existing suites only check
// colour contrast on a few pages, so structural rules (labels, roles, names,
// heading order) were never asserted across the app.
const PUBLIC_ROUTES: Array<[string, string]> = [
  ['/', '[aria-label="Casso AR — Trang chủ"]'],
  ['/login', 'form'],
  ['/signup', 'form'],
  ['/forgot-password', 'form'],
  // Without a token the page explains how to get one; with a token it is the
  // form. Both states are audited.
  ['/reset-password', 'h1'],
  ['/reset-password?token=stub-token', 'form'],
];

const AUTHED_ROUTES: Array<[string, string]> = [
  ['/dashboard', 'h1'],
  ['/customers', 'h1'],
  ['/receivables', 'h1'],
  ['/bank-connections', 'h1'],
  ['/exceptions', 'h1'],
  ['/reminders', 'h1'],
  ['/copilot', 'main h1'],
  ['/reports', 'h1'],
  ['/settings', 'h1'],
];

async function audit(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const failures = violations.map(
    (violation) =>
      `${violation.id} (${violation.impact}): ${violation.help} → ${violation.nodes
        .slice(0, 3)
        .map((node) => node.target.join(' '))
        .join(' | ')}`,
  );
  expect(failures, `axe violations on ${label}`).toEqual([]);
}

test.describe('axe accessibility audit', () => {
  for (const [path, ready] of PUBLIC_ROUTES) {
    test(`public ${path} has no axe violations`, async ({ page }) => {
      await openRoute(page, path, ready);
      await audit(page, path);
    });
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`authenticated routes have no axe violations in ${theme} mode`, async ({
      page,
    }) => {
      await page.addInitScript((mode) => {
        localStorage.setItem('casso:has-session', '1');
        localStorage.setItem('casso-ar:theme', mode);
      }, theme);
      for (const [path, ready] of AUTHED_ROUTES) {
        await openRoute(page, path, ready);
        await audit(page, `${path} (${theme})`);
      }
    });
  }
});
