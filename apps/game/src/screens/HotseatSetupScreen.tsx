import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button, Monogram, Muted, Screen, ScreenHeader, TextField } from '../components/ui';
import { PLAYER_COLORS } from '../theme';
import type { Settings } from '../storage';

/** "Due giocatori" on the same device: names, then play. The device passes hands at each turn. */
export function HotseatSetupScreen({ settings, onSettings, onPlay, onBack }: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onPlay: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const setName = (i: 0 | 1, v: string) => {
    const names: [string, string] = [...settings.names];
    names[i] = v;
    onSettings({ ...settings, names });
  };
  return (
    <Screen footer={<Button variant="primary" size="lg" label={t('home.start')} onPress={onPlay} />}>
      <ScreenHeader title={t('offline.two')} onBack={onBack} />
      <Muted>{t('hotseat.intro')}</Muted>
      {([0, 1] as const).map((i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <Monogram name={settings.names[i] || t(i ? 'players.p2' : 'players.p1')} color={PLAYER_COLORS[i]} size={50} />
          <View style={{ flex: 1 }}>
            <TextField label={t(i ? 'players.p2' : 'players.p1')} value={settings.names[i]} maxLength={20}
              placeholder={t('players.name')} onChangeText={(v) => setName(i, v)} />
          </View>
        </View>
      ))}
    </Screen>
  );
}
