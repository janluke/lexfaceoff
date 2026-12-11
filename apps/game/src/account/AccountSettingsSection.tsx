import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { LogOut, Trash2 } from 'lucide-react-native';
import { Body, Button, Card, ListRow, Muted, Notice, TextField } from '../components/ui';
import { space } from '../theme';
import { deleteAccount, listAccounts } from '../game/api';
import { useAccount } from './AccountContext';
import { accountErrorText } from './errors';

/** "Account" block of Impostazioni (the screen draws the section label): who is signed in, sign out, delete the account (with confirmation). */
export function AccountSettingsSection() {
  const { t } = useTranslation();
  const { me, ready, requireAccount, signOut, refresh } = useAccount();
  const [confirming, setConfirming] = useState(false);
  const [hasPassword, setHasPassword] = useState(true);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!confirming) return;
    listAccounts().then((a) => setHasPassword(a.some((x) => x.providerId === 'credential')), () => setHasPassword(true));
  }, [confirming]);

  if (!me) {
    return (
      <View style={{ gap: space.sm }}>
        <ListRow title={t('account.sheet.title')} subtitle={t('accountSettings.signedOut')} onPress={() => requireAccount(() => {})} />
      </View>
    );
  }

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await deleteAccount(hasPassword ? password : undefined);
      await refresh();
      setConfirming(false);
    } catch (e) {
      setError(accountErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      <Card style={{ gap: 2 }}>
        <Body>{me.name}</Body>
        <Muted style={{ fontSize: 13 }}>{ready ? me.email : t('accountSettings.incomplete')}</Muted>
      </Card>
      <ListRow icon={LogOut} title={t('accountSettings.signOut')} subtitle={t('accountSettings.signOutHint')} onPress={() => void signOut()} />
      {!confirming ? (
        <ListRow icon={Trash2} title={t('accountSettings.delete')} subtitle={t('accountSettings.deleteHint')} onPress={() => setConfirming(true)} />
      ) : (
        <Card style={{ gap: space.md }}>
          <Body>{t('accountSettings.deleteConfirm')}</Body>
          {hasPassword
            ? <TextField label={t('account.fields.password')} accessibilityLabel={t('account.fields.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            : <Muted style={{ fontSize: 13 }}>{t('accountSettings.deleteGoogle')}</Muted>}
          {!!error && <Notice tone="error">{error}</Notice>}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button label={t('common.cancel')} variant="ghost" style={{ flex: 1 }} onPress={() => { setConfirming(false); setError(''); setPassword(''); }} />
            <Button label={t('accountSettings.deleteSubmit')} variant="secondary" style={{ flex: 1 }} loading={busy}
              disabled={hasPassword && !password} onPress={() => void remove()} />
          </View>
        </Card>
      )}
    </View>
  );
}
