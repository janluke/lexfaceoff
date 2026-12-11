import { describe, expect, it } from 'vitest';
import { AVATAR_COLORS, defaultAvatarColor, initialOf, isAvatarColor, normalizeName } from '../src';

describe('profile', () => {
  it('normalizes names', () => {
    expect(normalizeName('  Anna   Maria ')).toBe('Anna Maria');
    expect(normalizeName('A')).toBeNull();
    expect(normalizeName('x'.repeat(21))).toBeNull();
    expect(normalizeName('Zoë')).toBe('Zoë');
    expect(normalizeName('Ann\u0007a')).toBeNull();
    expect(normalizeName(42)).toBeNull();
  });
  it('validates avatar colors', () => {
    expect(isAvatarColor('violet')).toBe(true);
    expect(isAvatarColor('#ff0000')).toBe(false);
    expect(AVATAR_COLORS).toContain(defaultAvatarColor('user-123'));
    expect(defaultAvatarColor('user-123')).toBe(defaultAvatarColor('user-123'));
  });
  it('takes the initial', () => {
    expect(initialOf(' élise')).toBe('É');
    expect(initialOf('')).toBe('?');
  });
});
