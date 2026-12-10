import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors } from '../theme';
import { reportUser } from '../game/api';
import type { DuelVideo } from './useDuelVideo';

/** Comandi del video: acceso/spento, microfono, camera, segnala e blocca. */
export function VideoBar({ video, opponentUid, compact }: { video: DuelVideo; opponentUid?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const [reporting, setReporting] = useState(false);
  const [done, setDone] = useState('');
  if (!video.supported) return compact ? null : <Text style={styles.note}>{t('video.unsupported')}</Text>;

  const report = async (reason: string) => {
    setReporting(false);
    if (video.wants) video.toggle();
    if (!opponentUid) return;
    try {
      await reportUser(opponentUid, reason);
      setDone(t('video.reported'));
    } catch (e) {
      setDone(t('online.error', { error: (e as Error).message }));
    }
  };

  let note = '';
  if (video.denied) note = t(`video.denied.${video.denied}`, { defaultValue: t('video.denied.other') });
  else if (video.wants && !video.active) note = t('video.waitingOther');
  else if (video.active && video.state === 'failed') note = t('video.failed', { error: video.error });
  else if (video.active && video.state !== 'connected') note = t('video.connecting');

  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        <Chip label={video.wants ? t('video.on') : t('video.off')} active={video.wants} onPress={video.toggle} />
        {video.active && (
          <>
            <Chip label={video.mic ? t('video.mic') : t('video.micOff')} active={video.mic} onPress={() => video.setMic(!video.mic)} />
            <Chip label={video.camera ? t('video.camera') : t('video.cameraOff')} active={video.camera} onPress={() => video.setCamera(!video.camera)} />
          </>
        )}
        {!!opponentUid && <Chip label={t('video.report')} danger onPress={() => setReporting((x) => !x)} />}
      </View>
      {reporting && (
        <View style={styles.row}>
          {(['inappropriate', 'minor', 'harassment', 'other'] as const).map((r) => (
            <Chip key={r} label={t(`video.reasons.${r}`)} danger onPress={() => void report(r)} />
          ))}
        </View>
      )}
      {!!(note || done) && <Text style={styles.note}>{done || note}</Text>}
    </View>
  );
}

function Chip({ label, onPress, active, danger }: { label: string; onPress: () => void; active?: boolean; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { borderColor: colors.accent }, danger && { borderColor: colors.bad }]}>
      <Text style={[styles.chipText, danger && { color: colors.bad }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12, backgroundColor: 'rgba(20,22,28,0.8)' },
  chipText: { color: colors.text, fontSize: 13 },
  note: { color: colors.muted, fontSize: 13 },
});
