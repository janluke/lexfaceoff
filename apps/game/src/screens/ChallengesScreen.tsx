import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { Curve } from '@lexfaceoff/game-core';
import { Button, ui } from '../components/ui';
import { Leaderboard } from '../components/Leaderboard';
import { colors } from '../theme';
import { createChallenge, ensureMe, getChallenge, myChallenges, type ChallengeSummary, type ServerChallenge } from '../game/api';
import { webBaseUrl } from '../game/challenge';

export const challengeLink = (id: string) => `${webBaseUrl()}?sfida=${id}`;

export async function shareLink(url: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share && /Android|iPhone|iPad/.test(navigator.userAgent)) { await nav.share({ url }).catch(() => {}); return false; }
    await navigator.clipboard.writeText(url);
    return true;
  }
  await Share.share({ message: url });
  return false;
}

/** Elenco delle sfide create o giocate, e creazione di una nuova. */
export function ChallengesScreen({ curve, onOpen, onPlay, onBack }: {
  curve: Curve;
  onOpen: (id: string) => void;
  onPlay: (c: ServerChallenge) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [list, setList] = useState<ChallengeSummary[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ensureMe().then(myChallenges).then(setList).catch((e) => setError(String(e.message)));
  }, []);

  const create = useCallback(async () => {
    setBusy(true);
    try {
      await ensureMe();
      const c = await createChallenge(curve);
      onPlay(await getChallenge(c.id));
    } catch (e) {
      setError(String((e as Error).message));
      setBusy(false);
    }
  }, [curve, onPlay]);

  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>{t('challenges.title')}</Text>
      <Text style={ui.muted}>{t('challenges.intro')}</Text>
      <Button label={t('challenges.new', { curve: t(`home.curve.${curve}`) })} primary onPress={create} disabled={busy} />
      {!!error && <Text style={[ui.muted, { color: colors.bad }]}>{t('online.error', { error })}</Text>}
      {list?.length === 0 && <Text style={ui.muted}>{t('challenges.empty')}</Text>}
      {list?.map((c) => (
        <Pressable key={c.id} onPress={() => onOpen(c.id)} style={{ backgroundColor: colors.panel, borderRadius: 12, padding: 14, gap: 4 }}>
          <View style={ui.row}>
            <Text style={ui.text}>{c.mine ? t('challenges.mine') : t('challenges.from', { name: c.creatorName })}</Text>
            <Text style={ui.muted}>{new Date(c.createdAt).toLocaleDateString('it-IT')}</Text>
          </View>
          <Text style={ui.muted}>
            {t(`home.curve.${c.curve}`)} · {t('challenges.players', { count: c.players })}
            {c.my ? ` · ${t('challenges.yourScore', { count: c.my.solved })}` : ` · ${t('challenges.toPlay')}`}
            {c.leader ? ` · ${t('challenges.leader', { name: c.leader.name, count: c.leader.solved })}` : ''}
          </Text>
        </Pressable>
      ))}
      <Button label={t('common.back')} onPress={onBack} />
    </ScrollView>
  );
}

/** Dettaglio di una sfida: classifica, gioca (una volta), condividi. */
export function ChallengeDetail({ id, onPlay, onBack }: { id: string; onPlay: (c: ServerChallenge) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const [c, setC] = useState<ServerChallenge | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    ensureMe().then(() => getChallenge(id)).then(setC).catch((e) => setError(String(e.message)));
  }, [id]);
  if (!c) {
    return (
      <View style={ui.screen}>
        <Text style={ui.muted}>{error ? t('online.error', { error }) : t('online.connecting')}</Text>
        <Button label={t('common.back')} onPress={onBack} />
      </View>
    );
  }
  const leader = c.entries[0];
  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>
        {c.creator.me ? t('challenges.mine') : t('challenge.title', { name: c.creator.name })}
      </Text>
      <Text style={ui.muted}>
        {t(`home.curve.${c.curve}`)}{leader && !c.played ? ` · ${t('challenges.leader', { name: leader.name, count: leader.solved })}` : ''}
      </Text>
      {!c.played && <Button label={t('challenge.accept')} primary onPress={() => onPlay(c)} />}
      <Button label={copied ? t('results.copied') : t('results.share')} onPress={async () => setCopied(await shareLink(challengeLink(c.id)))} />
      <Text style={ui.h2}>{t('challenges.ranking')}</Text>
      {c.played ? <Leaderboard entries={c.entries} /> : <Text style={ui.muted}>{t('challenges.hidden', { count: c.entries.length })}</Text>}
      <Button label={t('common.back')} onPress={onBack} />
    </ScrollView>
  );
}
