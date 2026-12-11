import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Mic } from 'lucide-react-native';
import type { Curve } from '@lexfaceoff/game-core';
import { Button, Card, ChoiceCard, Label, Muted, Screen, ScreenHeader, Toggle } from '../components/ui';
import { colors, fonts } from '../theme';
import type { Bests, Settings } from '../storage';
import { voiceSupported } from '../voice';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

/** "Da solo": pick the difficulty (only single player has one), voice on/off, play. */
export function SoloSetupScreen({ settings, bests, onSettings, onPlay, onBack }: {
  settings: Settings;
  bests: Bests;
  onSettings: (s: Settings) => void;
  onPlay: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const best = bests[settings.curve];
  return (
    <Screen footer={
      <Button variant="primary" size="lg" label={t('solo.play')} onPress={onPlay}
        sublabel={best ? t('solo.playSubBest', { curve: t(`home.curve.${settings.curve}`), count: best.solved }) : t(`home.curve.${settings.curve}`)} />
    }>
      <ScreenHeader title={t('offline.solo')} onBack={onBack} />
      <Muted>{t('solo.intro')}</Muted>
      <Label>{t('home.difficulty')}</Label>
      {CURVES.map((c) => (
        <ChoiceCard key={c} title={t(`home.curve.${c}`)} subtitle={t(`solo.curveSub.${c}`)} selected={settings.curve === c}
          onPress={() => onSettings({ ...settings, curve: c })}
          right={bests[c] ? (
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.record}>{bests[c]!.solved}</Text>
              <Text style={styles.recordLabel}>{t('solo.record')}</Text>
            </View>
          ) : undefined} />
      ))}
      <Card style={styles.voice}>
        <Mic size={22} color={settings.voice && voiceSupported ? colors.good : colors.muted} />
        <View style={{ flex: 1 }}>
          <Text style={styles.voiceLabel}>{t('home.voice')}</Text>
          <Text style={styles.voiceHint}>{voiceSupported ? t('home.voiceHint') : t('solo.voiceUnsupported')}</Text>
        </View>
        <Toggle label={t('home.voice')} value={settings.voice && voiceSupported} disabled={!voiceSupported}
          onChange={(voice) => onSettings({ ...settings, voice })} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  record: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 18 },
  recordLabel: { color: colors.muted, fontFamily: fonts.body, fontSize: 11 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  voiceLabel: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
  voiceHint: { color: colors.muted, fontFamily: fonts.body, fontSize: 13 },
});
