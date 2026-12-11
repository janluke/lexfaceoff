import { describe, expect, it } from 'vitest';
import { cleanName, guardAuthRequest, profileComplete, requireAccount, type SessionUser } from '../src/account';

const adult: SessionUser = { id: 'u1', name: 'Anna', email: 'a@b.it', birthDate: '1990-01-01' };
const noBirth: SessionUser = { ...adult, birthDate: null };
const authWith = (user: SessionUser | null) => ({ api: { getSession: async () => (user ? { user } : null) } });

describe('requireAccount', () => {
  it('rejects missing sessions and incomplete profiles', async () => {
    expect(await requireAccount(authWith(null), new Headers())).toEqual({ ok: false, status: 401, error: 'unauthorized' });
    expect(await requireAccount(authWith(noBirth), new Headers())).toEqual({ ok: false, status: 403, error: 'profile-incomplete' });
    const ok = await requireAccount(authWith(adult), new Headers());
    expect(ok.ok && ok.user).toEqual({ id: 'u1', name: 'Anna' });
    expect(profileComplete(adult)).toBe(true);
  });
});

describe('guardAuthRequest', () => {
  const signUp = '/api/auth/sign-up/email';
  const update = '/api/auth/update-user';
  const me = (u: SessionUser | null) => async () => u;

  it('requires name and birth date at sign-up', async () => {
    expect(await guardAuthRequest(signUp, { name: 'Anna' }, me(null))).toEqual({ status: 400, error: 'birthdate-invalid' });
    expect(await guardAuthRequest(signUp, { name: 'A', birthDate: '1990-01-01' }, me(null))).toEqual({ status: 400, error: 'name-invalid' });
    expect(await guardAuthRequest(signUp, { name: 'Anna', birthDate: '1990-01-01' }, me(null))).toBeNull();
    expect(await guardAuthRequest(signUp, { name: 'Anna', birthDate: '1990-01-01', avatarColor: 'red' }, me(null)))
      .toEqual({ status: 400, error: 'avatar-invalid' });
  });
  it('lets the birth date be set only once', async () => {
    expect(await guardAuthRequest(update, { birthDate: '1990-01-01' }, me(noBirth))).toBeNull();
    expect(await guardAuthRequest(update, { birthDate: '1980-01-01' }, me(adult))).toEqual({ status: 400, error: 'birthdate-locked' });
    expect(await guardAuthRequest(update, { birthDate: 'ieri' }, me(noBirth))).toEqual({ status: 400, error: 'birthdate-invalid' });
  });
  it('validates profile updates and ignores other routes', async () => {
    expect(await guardAuthRequest(update, { avatarColor: 'rose' }, me(adult))).toBeNull();
    expect(await guardAuthRequest(update, { name: ' ' }, me(adult))).toEqual({ status: 400, error: 'name-invalid' });
    expect(await guardAuthRequest(update, { emailVerified: true }, me(adult))).toEqual({ status: 400, error: 'field-not-allowed' });
    expect(await guardAuthRequest('/api/auth/sign-in/email', {}, me(null))).toBeNull();
  });
});

describe('cleanName', () => {
  it('fits Google display names into the name rules', () => {
    expect(cleanName('  Maria   Rossi ')).toBe('Maria Rossi');
    expect(cleanName('Giovanni Battista Maria Rossi')).toBe('Giovanni Battista Ma');
    expect(cleanName('X')).toBe('Giocatore');
    expect(cleanName(undefined)).toBe('Giocatore');
  });
});
