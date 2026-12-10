import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, ui } from '../components/ui';
import { colors } from '../theme';
import {
  acceptFriend, addFriend, ensureMe, friendsOverview, removeFriend, updateName,
  type Friend, type FriendsOverview, type Invite,
} from '../game/api';
import { webBaseUrl } from '../game/challenge';
import { shareLink } from './ChallengesScreen';

export const friendLink = (code: string) => `${webBaseUrl()}?amico=${code}`;

/**
 * Amici: il proprio codice e il link d'invito, richieste da accettare, elenco con chi è online,
 * inviti ricevuti a sfide e duelli. Da qui si sfida o si invita a un duello un amico.
 */
export function FriendsScreen({ name, initialCode, onName, onChallenge, onDuel, onInvite, onBack }: {
  name: string;
  initialCode?: string;
  onName: (n: string) => void;
  onChallenge: (f: Friend) => Promise<void>;
  onDuel: (f: Friend) => Promise<void>;
  onInvite: (i: Invite) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<FriendsOverview | null>(null);
  const [code, setCode] = useState(initialCode ?? '');
  const [myName, setMyName] = useState(name);
  const [msg, setMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const me = await ensureMe();
      if (!name && !me.isAnonymous) setMyName(me.name);
      setData(await friendsOverview());
    } catch (e) {
      setMsg(t('online.error', { error: (e as Error).message }));
    }
  }, [name, t]);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 10_000);
    return () => clearInterval(id);
  }, [refresh]);

  const act = async (key: string, f: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setMsg('');
    try {
      await f();
      if (ok) setMsg(ok);
      await refresh();
    } catch (e) {
      const err = (e as Error).message;
      setMsg(err === 'not-found' ? t('friends.codeNotFound') : err === 'self' ? t('friends.self') : t('online.error', { error: err }));
    } finally {
      setBusy(null);
    }
  };

  const add = () => act('add', async () => {
    const r = await addFriend(code);
    setCode('');
    setMsg(r.status === 'accepted' ? t('friends.nowFriends') : t('friends.requestSent'));
  });

  return (
    <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
      <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>{t('friends.title')}</Text>

      <Text style={ui.muted}>{t('players.name')}</Text>
      <View style={[ui.row, { flexWrap: 'nowrap' }]}>
        <TextInput style={[ui.input, { flex: 1, minWidth: 0 }]} value={myName} onChangeText={setMyName} maxLength={20} placeholder={t('players.name')} placeholderTextColor={colors.muted} />
        <Button label={t('account.saveName')} disabled={!myName.trim() || myName === name}
          onPress={() => act('name', async () => { await updateName(myName.trim()); onName(myName.trim()); })} />
      </View>

      {data && (
        <View style={{ backgroundColor: colors.panel, borderRadius: 12, padding: 14, gap: 8 }}>
          <Text style={ui.muted}>{t('friends.yourCode')}</Text>
          <Text style={[ui.title, { letterSpacing: 4, color: colors.accent, fontSize: 28 }]}>{data.code}</Text>
          <Button label={copied ? t('results.copied') : t('friends.shareLink')} onPress={async () => setCopied(await shareLink(friendLink(data.code)))} />
        </View>
      )}

      <View style={[ui.row, { flexWrap: 'nowrap' }]}>
        <TextInput style={[ui.input, { flex: 1, minWidth: 0, letterSpacing: 3 }]} value={code} autoCapitalize="characters" maxLength={10}
          onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder={t('friends.codePlaceholder')} placeholderTextColor={colors.muted} />
        <Button label={t('friends.add')} primary disabled={code.length < 5 || busy === 'add'} onPress={add} />
      </View>
      {!!msg && <Text style={ui.muted}>{msg}</Text>}

      {!!data?.invites.length && (
        <>
          <Text style={ui.h2}>{t('friends.invites')}</Text>
          {data.invites.map((i) => (
            <Pressable key={i.id} onPress={() => onInvite(i)} style={{ backgroundColor: colors.panel, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: colors.accent }}>
              <Text style={ui.text}>{t(i.kind === 'duel' ? 'friends.duelInvite' : 'friends.challengeInvite', { name: i.from.name })}</Text>
              <Text style={ui.muted}>{t(i.kind === 'duel' ? 'friends.tapToJoin' : 'friends.tapToPlay')}</Text>
            </Pressable>
          ))}
        </>
      )}

      {!!data?.incoming.length && (
        <>
          <Text style={ui.h2}>{t('friends.requests')}</Text>
          {data.incoming.map((f) => (
            <View key={f.id} style={ui.row}>
              <Text style={[ui.text, { flex: 1 }]}>{f.name}</Text>
              <Button label={t('friends.accept')} primary disabled={!!busy} onPress={() => act(f.id, () => acceptFriend(f.id))} />
              <Button label={t('friends.decline')} disabled={!!busy} onPress={() => act(f.id, () => removeFriend(f.id))} />
            </View>
          ))}
        </>
      )}

      <Text style={ui.h2}>{t('friends.list')}</Text>
      {data && !data.friends.length && <Text style={ui.muted}>{t('friends.none')}</Text>}
      {data?.friends.map((f) => (
        <View key={f.id} style={{ backgroundColor: colors.panel, borderRadius: 12, padding: 12, gap: 10 }}>
          <View style={ui.row}>
            <Text style={ui.text}>
              <Text style={{ color: f.online ? colors.good : colors.border }}>● </Text>{f.name}
            </Text>
            <Text style={ui.muted}>{f.online ? t('friends.online') : t('friends.offline')}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={t('friends.challenge')} style={{ flex: 1 }} disabled={!!busy} onPress={() => act(`c${f.id}`, () => onChallenge(f))} />
            <Button label={t('friends.duel')} style={{ flex: 1 }} disabled={!!busy} onPress={() => act(`d${f.id}`, () => onDuel(f))} />
          </View>
        </View>
      ))}

      {!!data?.outgoing.length && (
        <>
          <Text style={ui.h2}>{t('friends.pending')}</Text>
          {data.outgoing.map((f) => (
            <View key={f.id} style={ui.row}>
              <Text style={[ui.muted, { flex: 1 }]}>{f.name}</Text>
              <Button label={t('friends.cancel')} disabled={!!busy} onPress={() => act(f.id, () => removeFriend(f.id))} />
            </View>
          ))}
        </>
      )}

      <Button label={t('common.back')} onPress={onBack} />
    </ScrollView>
  );
}
