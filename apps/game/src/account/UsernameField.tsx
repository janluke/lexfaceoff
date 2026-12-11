import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react-native';
import { normalizeUsername, USERNAME_MAX_LENGTH, usernameKey } from '@lexfaceoff/game-core';
import { TextField } from '../components/ui';
import { colors, fonts } from '../theme';
import { usernameStatus } from '../game/api';

export type UsernameState = 'empty' | 'invalid' | 'checking' | 'available' | 'taken' | 'unknown';

/**
 * Username input with the rules underneath and a live "available / taken" check
 * (debounced). `current` is the player's own username, which always counts as available.
 */
export function UsernameField({ value, onChange, onState, current, error, autoFocus, onSubmitEditing }: {
  value: string;
  onChange: (v: string) => void;
  onState?: (s: UsernameState) => void;
  current?: string | null;
  error?: boolean;
  autoFocus?: boolean;
  onSubmitEditing?: () => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<UsernameState>('empty');
  const name = normalizeUsername(value);

  useEffect(() => {
    let alive = true;
    const set = (s: UsernameState) => { if (alive) { setState(s); onState?.(s); } };
    if (!value.trim()) { set('empty'); return; }
    if (!name) { set('invalid'); return; }
    if (current && usernameKey(current) === usernameKey(name)) { set('available'); return; }
    set('checking');
    const timer = setTimeout(() => {
      usernameStatus(name).then((r) => set(r.available ? 'available' : 'taken'), () => set('unknown'));
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  // onState is a setter from the parent: leaving it out avoids re-checking on every render.
  }, [value, name, current]);

  const bad = state === 'taken' || (error && state !== 'available' && state !== 'checking' && state !== 'unknown');
  const hint = state === 'taken' ? t('account.username.taken')
    : state === 'available' ? t('account.username.available')
      : state === 'checking' ? t('account.username.checking')
        : t('account.username.rules');
  const hintColor = state === 'taken' || (bad && state === 'invalid') ? colors.bad : state === 'available' ? colors.good : colors.muted;
  const Icon = state === 'available' ? Check : state === 'taken' ? X : null;

  return (
    <View style={{ gap: 6 }}>
      <TextField label={t('account.fields.name')} accessibilityLabel={t('account.fields.name')} value={value} onChangeText={onChange}
        maxLength={USERNAME_MAX_LENGTH} autoCapitalize="none" autoCorrect={false} spellCheck={false} autoComplete="username-new"
        returnKeyType="next" autoFocus={autoFocus} onSubmitEditing={onSubmitEditing}
        style={bad ? { borderColor: colors.bad } : state === 'available' ? { borderColor: colors.good } : undefined} />
      <View style={s.hint} accessibilityLiveRegion="polite">
        {Icon && <Icon size={14} color={hintColor} />}
        <Text style={[s.hintText, { color: hintColor }]}>{hint}</Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, flexShrink: 1 },
});
