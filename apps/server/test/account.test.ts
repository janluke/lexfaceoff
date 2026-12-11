import { describe, expect, it } from 'vitest';
import { guardAuthRequest, pendingUsername, profileComplete, requireAccount, type SessionUser } from '../src/account';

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
  it('treats a Google account without a chosen username as incomplete', async () => {
    const google: SessionUser = { ...adult, name: pendingUsername() };
    expect(profileComplete(google)).toBe(false);
    expect(await requireAccount(authWith(google), new Headers())).toEqual({ ok: false, status: 403, error: 'profile-incomplete' });
  });
});

describe('guardAuthRequest', () => {
  const signUp = '/api/auth/sign-up/email';
  const update = '/api/auth/update-user';
  const me = (u: SessionUser | null) => async () => u;
  const free = async () => true;

  it('requires name and birth date at sign-up', async () => {
    expect(await guardAuthRequest(signUp, { name: 'Anna' }, me(null), free)).toEqual({ status: 400, error: 'birthdate-invalid' });
    expect(await guardAuthRequest(signUp, { name: 'A', birthDate: '1990-01-01' }, me(null), free)).toEqual({ status: 400, error: 'name-invalid' });
    expect(await guardAuthRequest(signUp, { name: 'Anna', birthDate: '1990-01-01' }, me(null), free)).toBeNull();
    expect(await guardAuthRequest(signUp, { name: 'Anna', birthDate: '1990-01-01', avatarColor: 'red' }, me(null), free))
      .toEqual({ status: 400, error: 'avatar-invalid' });
  });
  it('lets the birth date be set only once', async () => {
    expect(await guardAuthRequest(update, { birthDate: '1990-01-01' }, me(noBirth), free)).toBeNull();
    expect(await guardAuthRequest(update, { birthDate: '1980-01-01' }, me(adult), free)).toEqual({ status: 400, error: 'birthdate-locked' });
    expect(await guardAuthRequest(update, { birthDate: 'ieri' }, me(noBirth), free)).toEqual({ status: 400, error: 'birthdate-invalid' });
  });
  it('validates profile updates and ignores other routes', async () => {
    expect(await guardAuthRequest(update, { avatarColor: 'rose' }, me(adult), free)).toBeNull();
    expect(await guardAuthRequest(update, { name: ' ' }, me(adult), free)).toEqual({ status: 400, error: 'name-invalid' });
    expect(await guardAuthRequest(update, { emailVerified: true }, me(adult), free)).toEqual({ status: 400, error: 'field-not-allowed' });
    expect(await guardAuthRequest('/api/auth/sign-in/email', {}, me(null), free)).toBeNull();
  });
});

describe('usernames', () => {
  const update = '/api/auth/update-user';
  it('rejects names that are not valid usernames', async () => {
    expect(await guardAuthRequest(update, { name: 'Anna Maria' }, async () => adult, async () => true)).toEqual({ status: 400, error: 'name-invalid' });
  });
  it('rejects names taken by someone else, but not by the player themselves', async () => {
    const seen: (string | undefined)[] = [];
    const takenByOthers = async (_name: string, except?: string) => { seen.push(except); return false; };
    expect(await guardAuthRequest(update, { name: 'anna' }, async () => adult, takenByOthers)).toEqual({ status: 400, error: 'name-taken' });
    expect(seen).toEqual(['u1']);
    expect(await guardAuthRequest('/api/auth/sign-up/email', { name: 'anna', birthDate: '1990-01-01' }, async () => null, takenByOthers))
      .toEqual({ status: 400, error: 'name-taken' });
  });
  it('makes unique placeholders that are never valid usernames', () => {
    const a = pendingUsername();
    expect(a).not.toBe(pendingUsername());
    expect(a.startsWith('~')).toBe(true);
  });
});
