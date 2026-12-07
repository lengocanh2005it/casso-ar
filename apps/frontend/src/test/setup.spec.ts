import { describe, expect, it } from 'vitest';

describe('test environment', () => {
  it('provides a working localStorage under Node web storage shims', () => {
    expect(localStorage).toBeDefined();
    localStorage.setItem('setup-check', 'ok');
    expect(localStorage.getItem('setup-check')).toBe('ok');
    localStorage.clear();
    expect(localStorage.getItem('setup-check')).toBeNull();
  });
});
