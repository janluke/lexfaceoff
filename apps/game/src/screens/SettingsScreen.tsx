import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BookOpen, HardDriveDownload, Mic, UserRound, Volume2 } from 'lucide-react-native';
import { DEFAULT_MATCH_RULES } from '@lexfaceoff/game-core';
import { Button, Card, IconTile, Label, ListRow, Muted, Screen, ScreenHeader, Toggle } from '../components/ui';
import { colors, fonts } from '../theme';
import type { Settings } from '../storage';
import { installOfflineVoice, offlineVoiceState, voiceSupported, type OfflineVoiceState } from '../voice';

/** Settings: voice answers, sounds, account and how to play. `account` replaces the default account row. */
export function SettingsScreen({ settings, onSettings, onAccount, account, onBack }: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onAccount?: () => void;
  account?: ReactNode;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Screen>
      <ScreenHeader title={t('menu.settings')} onBack={onBack} />
      <Label>{t('settings.game')}</Label>
      <Card style={styles.row}>
        <IconTile icon={Mic} size={42} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('home.voice')}</Text>
          <Text style={styles.sub}>{voiceSupported ? t('home.voiceHint') : t('solo.voiceUnsupported')}</Text>
        </View>
        <Toggle label={t('home.voice')} value={settings.voice && voiceSupported} disabled={!voiceSupported}
          onChange={(voice) => onSettings({ ...settings, voice })} />
      </Card>
      {settings.voice && voiceSupported && <OfflineVoiceCard settings={settings} onSettings={onSettings} />}
      <Card style={styles.row}>
        <IconTile icon={Volume2} size={42} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('settings.sound')}</Text>
          <Text style={styles.sub}>{t('settings.soundHint')}</Text>
        </View>
        <Toggle label={t('settings.sound')} value={settings.sound} onChange={(sound) => onSettings({ ...settings, sound })} />
      </Card>
      <Label>{t('settings.account')}</Label>
      {account ?? (onAccount && <ListRow icon={UserRound} title={t('account.title')} subtitle={t('settings.accountSub')} onPress={onAccount} />)}
      <Label>{t('home.rules')}</Label>
      <Card style={[styles.row, { alignItems: 'flex-start' }]}>
        <IconTile icon={BookOpen} size={42} />
        <Muted style={{ flex: 1 }}>
          {t('home.rulesText', { seconds: DEFAULT_MATCH_RULES.playerTimeMs / 1000, interval: DEFAULT_MATCH_RULES.revealIntervalMs / 1000 })}
        </Muted>
      </Card>
    </Screen>
  );
}

/**
 * Browser only (Chrome/Edge): choice of the on-device recognizer instead of the cloud one, which stays the
 * default. It becomes selectable once its Italian pack is downloaded.
 */
function OfflineVoiceCard({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const { t } = useTranslation();
  const [state, setState] = useState<OfflineVoiceState | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    offlineVoiceState().then((s) => alive && setState(s));
    return () => { alive = false; };
  }, []);

  if (!state || state === 'unsupported') return null;
  const ready = state === 'available';
  const download = async () => {
    setFailed(false);
    setState('downloading');
    const ok = await installOfflineVoice();
    const next = await offlineVoiceState();
    setState(next);
    if (!ok || next !== 'available') setFailed(true);
  };
  const hint = state === 'unavailable' ? t('settings.offlineVoiceUnavailable')
    : failed ? t('settings.offlineVoiceFailed')
    : ready ? t('settings.offlineVoiceReady')
    : t('settings.offlineVoiceHint');

  return (
    <Card style={styles.row}>
      <IconTile icon={HardDriveDownload} size={42} />
      <View style={{ flex: 1, gap: 8 }}>
        <View>
          <Text style={styles.title}>{t('settings.offlineVoice')}</Text>
          <Text style={styles.sub}>{hint}</Text>
        </View>
        {(state === 'downloadable' || state === 'downloading') && (
          <Button size="sm" variant="secondary" style={{ alignSelf: 'flex-start' }}
            label={state === 'downloading' ? t('settings.offlineVoiceDownloading') : t('settings.offlineVoiceDownload')}
            loading={state === 'downloading'} disabled={state === 'downloading'} onPress={download} />
        )}
      </View>
      <Toggle label={t('settings.offlineVoice')} value={settings.offlineVoice && ready} disabled={!ready}
        onChange={(offlineVoice) => onSettings({ ...settings, offlineVoice })} />
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  sub: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
