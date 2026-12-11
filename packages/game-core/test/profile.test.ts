import { describe, expect, it } from 'vitest';
import { AVATAR_COLORS, defaultAvatarColor, initialOf, isAvatarColor, normalizeUsername } from '../src';

describe('profile', () => {
  it('normalizes names', () => {
    expect(normalizeUsername('  anna_92 ')).toBe('anna_92');
    expect(normalizeUsername('Anna.Rossi')).toBe('Anna.Rossi');
    expect(normalizeUsername('an')).toBeNull();
    expect(normalizeUsername('x'.repeat(21))).toBeNull();
    expect(normalizeUsername('Anna Maria')).toBeNull();
    expect(normalizeUsername('Zoë')).toBeNull();
    expect(normalizeUsername('.anna')).toBeNull();
    expect(normalizeUsername('anna.')).toBeNull();
    expect(normalizeUsername('an..na')).toBeNull();
    expect(normalizeUsername('_anna')).toBeNull();
    expect(normalizeUsername(42)).toBeNull();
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
