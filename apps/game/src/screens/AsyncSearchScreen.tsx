import { useTranslation } from 'react-i18next';
import { ASYNC_RANGES } from '@lexfaceoff/game-core';
import { Button, ChoiceCard, Label, Muted, Screen, ScreenHeader } from '../components/ui';
import type { Level } from '../game/duels';
import { LevelCard } from './RandomOpponentSection';

/**
 * "Avversario casuale, in differita": before joining the queue, choose which levels you accept.
 * Automatic = closest first, widening with time; a fixed range is a hard condition.
 */
export function AsyncSearchScreen({ name, level, range, onRange, onSearch, busy, onBack }: {
  name: string;
  level: Level | null;
  range: number | null;
  onRange: (range: number | null) => void;
  onSearch: () => void;
  busy?: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const rating = level?.rating ?? null;
  return (
    <Screen footer={<Button variant="primary" size="lg" label={t('duels.search')} onPress={onSearch} loading={busy} disabled={busy} />}>
      <ScreenHeader title={t('duels.searchTitle')} onBack={onBack} />
      <Muted>{t('duels.searchIntro')}</Muted>
      <LevelCard name={name} level={level} />
      <Label>{t('duels.range')}</Label>
      <ChoiceCard title={t('duels.rangeAuto')} subtitle={t('duels.rangeAutoSub')} selected={range === null} onPress={() => onRange(null)} />
      {ASYNC_RANGES.map((r) => (
        <ChoiceCard key={r} title={t('duels.rangeFixed', { range: r })} selected={range === r} onPress={() => onRange(r)}
          subtitle={rating !== null ? t('duels.rangeFixedSub', { min: Math.max(0, rating - r), max: rating + r }) : undefined} />
      ))}
    </Screen>
  );
}
