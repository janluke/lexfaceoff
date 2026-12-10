import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, ui } from '../components/ui';
import { colors } from '../theme';
import { getMe, signIn, signOut, signUp, updateName, type Me } from '../game/api';

/** Account: da ospite si gioca subito; registrandosi le sfide restano e si ritrovano su altri dispositivi. */
export function AccountScreen({ onName, onBack }: { onName: (n: string) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const refresh = () => getMe().then((m) => { setMe(m); if (m && !m.isAnonymous) { setName(m.name); onName(m.name); } });
  useEffect(() => { void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (f: () => Promise<unknown>) => {
    setMsg('');
    try { await f(); await refresh(); } catch (e) { setMsg(t('account.error', { error: (e as Error).message })); }
  };

  const registered = me && !me.isAnonymous;
  return (
    <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
      <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>{t('account.title')}</Text>
      {registered ? (
        <>
          <Text style={ui.text}>{t('account.signedIn', { email: me.email })}</Text>
          <Text style={ui.muted}>{t('players.name')}</Text>
          <TextInput style={ui.input} value={name} onChangeText={setName} maxLength={20} />
          <Button label={t('account.saveName')} onPress={() => run(async () => { await updateName(name); onName(name); })} />
          <Button label={t('account.signOut')} onPress={() => run(signOut)} />
        </>
      ) : (
        <>
          <Text style={ui.muted}>{t('account.why')}</Text>
          <TextInput style={ui.input} value={name} onChangeText={setName} placeholder={t('players.name')} placeholderTextColor={colors.muted} maxLength={20} />
          <TextInput style={ui.input} value={email} onChangeText={setEmail} placeholder="Email" placeholderTextColor={colors.muted}
            autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <TextInput style={ui.input} value={password} onChangeText={setPassword} placeholder={t('account.password')} placeholderTextColor={colors.muted}
            secureTextEntry autoComplete="password" />
          <Button label={t('account.signUp')} primary disabled={!email || password.length < 8 || !name}
            onPress={() => run(async () => { await signUp(email, password, name); onName(name); })} />
          <Button label={t('account.signIn')} disabled={!email || !password} onPress={() => run(() => signIn(email, password))} />
        </>
      )}
      {!!msg && <Text style={[ui.muted, { color: colors.bad }]}>{msg}</Text>}
      <Button label={t('common.back')} onPress={onBack} />
    </ScrollView>
  );
}
