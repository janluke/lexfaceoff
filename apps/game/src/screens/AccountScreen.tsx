import { useEffect, useState } from 'react';

import { useTranslation } from 'react-i18next';
import { Button, Card, Muted, Notice, Screen, ScreenHeader, TextField, Body } from '../components/ui';
import { ageOn } from '@lexfaceoff/game-core';
import { getMe, signIn, signOut, signUp, updateName, type Me } from '../game/api';

/** "GG/MM/AAAA" (o con trattini/punti) → "AAAA-MM-GG", null se non valida. */
export function parseBirth(text: string): string | null {
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return ageOn(iso) === null ? null : iso;
}

/** Account: da ospite si gioca subito; registrandosi le sfide restano e si ritrovano su altri dispositivi. */
export function AccountScreen({ onName, onBack }: { onName: (n: string) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birth, setBirth] = useState('');
  const birthIso = parseBirth(birth);
  const [msg, setMsg] = useState('');
  const refresh = () => getMe().then((m) => { setMe(m); if (m && !m.isAnonymous) { setName(m.name); onName(m.name); } });
  useEffect(() => { void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (f: () => Promise<unknown>) => {
    setMsg('');
    try { await f(); await refresh(); } catch (e) { setMsg(t('account.error', { error: (e as Error).message })); }
  };

  const registered = me && !me.isAnonymous;
  return (
    <Screen>
      <ScreenHeader title={t('account.title')} onBack={onBack} />
      {registered ? (
        <>
          <Card><Body>{t('account.signedIn', { email: me.email })}</Body></Card>
          <TextField label={t('players.name')} value={name} onChangeText={setName} maxLength={20} />
          <Button variant="primary" label={t('account.saveName')} onPress={() => run(async () => { await updateName(name); onName(name); })} />
          <Button label={t('account.signOut')} onPress={() => run(signOut)} />
        </>
      ) : (
        <>
          <Muted>{t('account.why')}</Muted>
          <TextField label={t('players.name')} value={name} onChangeText={setName} maxLength={20} autoComplete="nickname" />
          <TextField label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <TextField label={t('account.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
          <TextField label={t('account.birth')} value={birth} onChangeText={setBirth} keyboardType="numbers-and-punctuation" maxLength={10} placeholder="GG/MM/AAAA" />
          <Muted style={{ fontSize: 13 }}>{t('account.birthWhy')}</Muted>
          <Button variant="primary" size="lg" label={t('account.signUp')} disabled={!email || password.length < 8 || !name || !birthIso}
            onPress={() => run(async () => { await signUp(email, password, name, birthIso!); onName(name); })} />
          <Button label={t('account.signIn')} disabled={!email || !password} onPress={() => run(() => signIn(email, password))} />
        </>
      )}
      {!!msg && <Notice tone="error">{msg}</Notice>}
    </Screen>
  );
}
