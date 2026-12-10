import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { DEFAULT_MATCH_RULES, type Curve } from '@lexfaceoff/game-core';
import { Button, ui } from '../components/ui';
import { colors } from '../theme';
import type { Bests, Settings } from '../storage';
import { voiceSupported } from '../voice';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

export function HomeScreen({ settings, bests, onSettings, onSolo, onHotseat, onOnline, onlineAvailable, onChallenges, onAccount, onFriends, friendsBadge }: {
  settings: Settings;
  bests: Bests;
  onSettings: (s: Settings) => void;
  onSolo: () => void;
  onHotseat: () => void;
  onOnline: () => void;
  onlineAvailable: boolean;
  onChallenges: () => void;
  onAccount: () => void;
  onFriends: () => void;
  friendsBadge: number;
}) {
  const { t } = useTranslation();
  const [hotseat, setHotseat] = useState(false);
  const best = bests[settings.curve];
  const setName = (i: 0 | 1, v: string) => {
    const names: [string, string] = [...settings.names];
    names[i] = v;
    onSettings({ ...settings, names });
  };

  return (
    <ScrollView contentContainerStyle={ui.screen} keyboardShouldPersistTaps="handled">
      <View style={{ marginTop: 24 }}>
        <Text style={ui.title}>Lex<Text style={{ color: colors.accent }}>Face</Text>Off</Text>
        <Text style={ui.muted}>{t('app.tagline')}</Text>
      </View>

      <Text style={ui.h2}>{t('home.difficulty')}</Text>
      <View style={styles.seg}>
        {CURVES.map((c) => (
          <Button key={c} label={t(`home.curve.${c}`)} active={settings.curve === c} style={{ flex: 1 }}
            onPress={() => onSettings({ ...settings, curve: c })} />
        ))}
      </View>

      <View style={ui.row}>
        <View style={{ flex: 1 }}>
          <Text style={ui.text}>{t('home.voice')}</Text>
          <Text style={ui.muted}>{t('home.voiceHint')}</Text>
        </View>
        <Switch value={settings.voice && voiceSupported} disabled={!voiceSupported}
          onValueChange={(voice) => onSettings({ ...settings, voice })} />
      </View>

      <Button label={t('home.solo')} primary onPress={onSolo} />
      <Text style={[ui.muted, { textAlign: 'center' }]}>
        {best ? t('home.best', { solved: best.solved }) : t('home.noBest')}
      </Text>

      <Button label={t('home.hotseat')} active={hotseat} onPress={() => setHotseat((x) => !x)} />
      {hotseat && (
        <View style={{ gap: 10 }}>
          {([0, 1] as const).map((i) => (
            <TextInput key={i} style={ui.input} value={settings.names[i]} placeholder={t(i ? 'players.p2' : 'players.p1')}
              placeholderTextColor={colors.muted} maxLength={20} onChangeText={(v) => setName(i, v)} />
          ))}
          <Button label={t('home.start')} primary onPress={onHotseat} />
        </View>
      )}
      {onlineAvailable && (
        <>
          <Button label={friendsBadge ? t('home.friendsBadge', { count: friendsBadge }) : t('home.friends')} active={friendsBadge > 0} onPress={onFriends} />
          <Button label={t('home.online')} onPress={onOnline} />
          <Button label={t('home.challenges')} onPress={onChallenges} />
          <Button label={t('home.account')} onPress={onAccount} />
        </>
      )}

      <Text style={ui.h2}>{t('home.rules')}</Text>
      <Text style={ui.muted}>
        {t('home.rulesText', { seconds: DEFAULT_MATCH_RULES.playerTimeMs / 1000, interval: DEFAULT_MATCH_RULES.revealIntervalMs / 1000 })}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  seg: { flexDirection: 'row', gap: 8 },
});
