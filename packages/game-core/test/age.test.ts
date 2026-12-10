import { describe, expect, it } from 'vitest';
import { ageOn, isAdult } from '../src';

const today = new Date(Date.UTC(2026, 11, 10));
describe('età', () => {
  it('conta gli anni compiuti', () => {
    expect(ageOn('2008-12-10', today)).toBe(18);
    expect(ageOn('2008-12-11', today)).toBe(17);
    expect(isAdult('2008-12-11', today)).toBe(false);
    expect(isAdult('1990-01-01', today)).toBe(true);
  });
  it('rifiuta date non valide', () => {
    expect(ageOn('2001-02-30', today)).toBeNull();
    expect(ageOn('ieri', today)).toBeNull();
    expect(isAdult(null, today)).toBe(false);
    expect(ageOn('2030-01-01', today)).toBeNull();
  });
});
