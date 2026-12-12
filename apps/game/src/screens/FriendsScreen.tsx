import { useCallback, useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Share2, Swords, UserPlus, X } from 'lucide-react-native';
import type { FriendPresence } from '@lexfaceoff/game-core';
import { Button, Card, IconButton, Label, Monogram, Muted, Notice, Screen, ScreenHeader, TextField, Toggle } from '../components/ui';
import { PresenceLabel } from '../components/PresenceDot';
import { ShareButtons } from '../components/ShareButtons';
import { useEntrance } from '../components/motion';
import { colors, fonts, radius, space } from '../theme';
import {
  acceptFriend, addFriend, friendsOverview, removeFriend, setHidePresence,
  type Friend, type FriendsOverview,
} from '../game/api';
import { webBaseUrl } from '../game/challenge';
import { live, useLiveEvents, usePresence } from '../live/live';

export const friendLink = (code: string) => `${webBaseUrl()}?friend=${code}`;

/**
 * Amici: requests to accept, friends online (or in a live duel) and offline with when they were last seen,
 * "Sfida" on each friend, and "Invita amici" (own code and link, or a friend's code).
 */
export function FriendsScreen({ initialCode, onChallenge, onBack }: {
  /** Friend code from an invite link (?friend=…): opens the invite panel with it filled in. */
  initialCode?: string;
  onChallenge: (f: Friend) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<FriendsOverview | null>(null);
  const [inviting, setInviting] = useState(!!initialCode);
  const [code, setCode] = useState(initialCode ?? '');
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'error' | 'good' } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const presence = usePresence();

  const refresh = useCallback(async () => {
    try {
      setData(await friendsOverview());
    } catch (e) {
      setMsg({ text: t('online.error', { error: (e as Error).message }), tone: 'error' });
    }
  }, [t]);

  useEffect(() => void refresh(), [refresh]);
  // Requests and friendships change live: no polling needed while the live channel is up.
  useLiveEvents((e) => { if (e.t === 'friends') void refresh(); });

  const act = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    setMsg(null);
    try {
      await f();
      await refresh();
      live.sync();
    } catch (e) {
      const err = (e as Error).message;
      setMsg({ text: err === 'not-found' ? t('friends.codeNotFound') : err === 'self' ? t('friends.self') : t('online.error', { error: err }), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const add = () => act('add', async () => {
    const r = await addFriend(code);
    setCode('');
    setMsg({ text: r.status === 'accepted' ? t('friends.nowFriends') : t('friends.requestSent'), tone: 'good' });
  });

  const toggleHidden = (visible: boolean) => act('hide', async () => {
    await setHidePresence(!visible);
  });

  const statusOf = (f: Friend): FriendPresence | undefined => presence[f.id] ?? f.presence;
  const isOn = (f: Friend) => (statusOf(f)?.status ?? 'offline') !== 'offline';
  const onlineFriends = data?.friends.filter(isOn) ?? [];
  const offlineFriends = data?.friends.filter((f) => !isOn(f)) ?? [];

  const footer = !inviting ? (
    <Button label={t('friends.invite')} icon={UserPlus} variant="primary" size="lg" onPress={() => setInviting(true)} />
  ) : null;

  return (
    <Screen footer={footer}>
      <ScreenHeader title={t('friends.title')} onBack={onBack} />

      {inviting && data && (
        <Card style={{ gap: space.md }}>
          <View style={s.inviteHead}>
            <Text style={s.cardTitle}>{t('friends.invite')}</Text>
            <IconButton icon={X} label={t('common.close')} onPress={() => setInviting(false)} size={40} />
          </View>
          <Muted>{t('friends.yourCode')}</Muted>
          <Text style={s.code} selectable>{data.code}</Text>
          <ShareButtons url={friendLink(data.code)} title={t('share.friendTitle')} message={t('share.friendMsg')} />
          <View style={s.divider} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <TextField label={t('friends.haveCode')} value={code} autoCapitalize="characters" maxLength={10}
                style={{ letterSpacing: 3 }} placeholder={t('friends.codePlaceholder')}
                onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} onSubmitEditing={() => void add()} />
            </View>
            <Button label={t('friends.add')} variant="primary" disabled={code.length < 5} loading={busy === 'add'} onPress={() => void add()} />
          </View>
        </Card>
      )}
      {!!msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {!!data?.incoming.length && (
        <>
          <Label>{t('friends.requestsCount', { count: data.incoming.length })}</Label>
          {data.incoming.map((f, i) => (
            <Row key={f.id} index={i} friend={f}
              right={(
                <View style={{ flexDirection: 'row', gap: space.sm }}>
                  <IconButton icon={X} label={t('friends.decline')} size={40} onPress={() => void act(f.id, () => removeFriend(f.id))} />
                  <Button label={t('friends.accept')} variant="primary" size="sm" disabled={!!busy} onPress={() => void act(f.id, () => acceptFriend(f.id))} />
                </View>
              )} />
          ))}
        </>
      )}

      {data && !data.friends.length && !data.incoming.length && (
        <Card style={{ gap: space.sm, alignItems: 'flex-start' }}>
          <Muted>{t('friends.none')}</Muted>
          {!inviting && <Button label={t('friends.shareLink')} icon={Share2} variant="secondary" onPress={() => setInviting(true)} />}
        </Card>
      )}

      {!!onlineFriends.length && <Label>{t('friends.onlineCount', { count: onlineFriends.length })}</Label>}
      {onlineFriends.map((f, i) => (
        <Row key={f.id} index={i} friend={f} presence={statusOf(f)}
          right={<Button label={t('friends.challenge')} icon={Swords} variant="secondary" size="sm" onPress={() => onChallenge(f)} />} />
      ))}
      {!!offlineFriends.length && <Label>{t('friends.offlineList')}</Label>}
      {offlineFriends.map((f, i) => (
        <Row key={f.id} index={onlineFriends.length + i} friend={f} presence={statusOf(f)} dim
          right={<Button label={t('friends.challenge')} icon={Swords} variant="secondary" size="sm" onPress={() => onChallenge(f)} />} />
      ))}

      {!!data?.outgoing.length && (
        <>
          <Label>{t('friends.pending')}</Label>
          {data.outgoing.map((f, i) => (
            <Row key={f.id} index={i} friend={f} subtitle={t('friends.waitingAccept')}
              right={<Button label={t('friends.cancel')} variant="ghost" size="sm" disabled={!!busy} onPress={() => void act(f.id, () => removeFriend(f.id))} />} />
          ))}
        </>
      )}

      {data && (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.rowTitle}>{t('friends.showStatus')}</Text>
            <Text style={s.small}>{data.hidePresence ? t('friends.statusHidden') : t('friends.statusVisible')}</Text>
          </View>
          <Toggle value={!data.hidePresence} label={t('friends.showStatus')} disabled={busy === 'hide'} onChange={(v) => void toggleHidden(v)} />
        </Card>
      )}
    </Screen>
  );
}

function Row({ friend, index, presence, subtitle, right, dim }: {
  friend: Friend; index: number; presence?: FriendPresence; subtitle?: string; right?: React.ReactNode; dim?: boolean;
}) {
  const style = useEntrance(Math.min(index, 8) * 50);
  return (
    <Animated.View style={style}>
      <Card style={[s.row, dim && { opacity: 0.88 }]}>
        <Monogram name={friend.name} color={colors.accentText} size={44} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{friend.name}</Text>
          {presence ? <PresenceLabel presence={presence} /> : subtitle ? <Text style={s.small}>{subtitle}</Text> : null}
        </View>
        {right}
      </Card>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
  rowTitle: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  small: { color: colors.soft, fontFamily: fonts.body, fontSize: 13 },
  cardTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 18 },
  inviteHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  code: { color: colors.accentText, fontFamily: fonts.display, fontSize: 30, letterSpacing: 5 },
  divider: { height: 1, backgroundColor: colors.line, borderRadius: radius.sm },
});
