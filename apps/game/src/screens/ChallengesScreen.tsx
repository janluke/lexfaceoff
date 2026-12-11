import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { Curve } from '@lexfaceoff/game-core';
import { Button, Label, ListRow, Muted, Notice, Screen, ScreenHeader } from '../components/ui';
import { Swords } from 'lucide-react-native';
import { Leaderboard } from '../components/Leaderboard';
import { createChallenge, ensureMe, getChallenge, myChallenges, type ChallengeSummary, type ServerChallenge } from '../game/api';
import { webBaseUrl } from '../game/challenge';
import { ShareButtons } from '../components/ShareButtons';

export const challengeLink = (id: string) => `${webBaseUrl()}?sfida=${id}`;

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
    <Screen footer={<Button variant="primary" size="lg" label={t('challenges.new', { curve: t(`home.curve.${curve}`) })} onPress={create} loading={busy} />}>
      <ScreenHeader title={t('challenges.title')} onBack={onBack} />
      <Muted>{t('challenges.intro')}</Muted>
      {!!error && <Notice tone="error">{t('online.error', { error })}</Notice>}
      {list === null && !error && <Notice>{t('online.connecting')}</Notice>}
      {list?.length === 0 && <Notice>{t('challenges.empty')}</Notice>}
      {list?.map((c) => (
        <ListRow key={c.id} icon={Swords} onPress={() => onOpen(c.id)}
          title={c.mine ? t('challenges.mine') : t('challenges.from', { name: c.creatorName })}
          subtitle={`${t(`home.curve.${c.curve}`)} · ${new Date(c.createdAt).toLocaleDateString('it-IT')} · ${t('challenges.players', { count: c.players })}`
            + (c.my ? ` · ${t('challenges.yourScore', { count: c.my.solved })}` : ` · ${t('challenges.toPlay')}`)
            + (c.leader ? ` · ${t('challenges.leader', { name: c.leader.name, count: c.leader.solved })}` : '')} />
      ))}
    </Screen>
  );
}

/** Dettaglio di una sfida: classifica, gioca (una volta), condividi. */
export function ChallengeDetail({ id, onPlay, onBack }: { id: string; onPlay: (c: ServerChallenge) => void; onBack: () => void }) {
  const { t } = useTranslation();
  const [c, setC] = useState<ServerChallenge | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    ensureMe().then(() => getChallenge(id)).then(setC).catch((e) => setError(String(e.message)));
  }, [id]);
  if (!c) {
    return (
      <Screen>
        <ScreenHeader title={t('challenges.title')} onBack={onBack} />
        {error ? <Notice tone="error">{t('online.error', { error })}</Notice> : <Notice>{t('online.connecting')}</Notice>}
      </Screen>
    );
  }
  const leader = c.entries[0];
  const myEntry = c.entries.find((e) => e.me);
  return (
    <Screen footer={!c.played ? <Button variant="primary" size="lg" label={t('challenge.accept')} onPress={() => onPlay(c)} /> : undefined}>
      <ScreenHeader title={c.creator.me ? t('challenges.mine') : t('challenge.title', { name: c.creator.name })} onBack={onBack} />
      <Muted>
        {t(`home.curve.${c.curve}`)}{leader && !c.played ? ` · ${t('challenges.leader', { name: leader.name, count: leader.solved })}` : ''}
      </Muted>
      <ShareButtons url={challengeLink(c.id)} title={t('share.challengeTitle')}
        message={myEntry ? t('share.challengeMsg', { name: myEntry.name, count: myEntry.solved }) : t('share.challengeOpenMsg', { name: c.creator.name })} />
      <Label>{t('challenges.ranking')}</Label>
      {c.played ? <Leaderboard entries={c.entries} /> : <Notice>{t('challenges.hidden', { count: c.entries.length })}</Notice>}
      <View />
    </Screen>
  );
}
