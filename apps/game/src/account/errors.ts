import type { TFunction } from 'i18next';
import { ApiError } from '../game/api';

/** Server and Better Auth error codes → a sentence the player understands. */
export function accountErrorText(e: unknown, t: TFunction): string {
  const code = e instanceof ApiError ? e.code : '';
  const known: Record<string, string> = {
    USER_ALREADY_EXISTS: 'emailTaken',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'emailTaken',
    INVALID_EMAIL: 'emailInvalid',
    INVALID_EMAIL_OR_PASSWORD: 'wrongLogin',
    INVALID_PASSWORD: 'wrongPassword',
    PASSWORD_TOO_SHORT: 'passwordShort',
    PASSWORD_TOO_LONG: 'passwordLong',
    SESSION_EXPIRED: 'sessionOld',
    'name-invalid': 'nameInvalid',
    'name-taken': 'nameTaken',
    'birthdate-invalid': 'birthInvalid',
    'birthdate-locked': 'birthLocked',
    'no-server': 'noServer',
  };
  const key = known[code];
  if (key) return t(`account.errors.${key}`);
  if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) return t('account.errors.network');
  return t('account.errors.generic');
}
