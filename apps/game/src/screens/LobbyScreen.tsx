import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Flag, Mic, MicOff, Video, VideoOff } from 'lucide-react-native';
import type { RedactedSnapshot, RoomPlayer, RoomSnapshot } from '@lexfaceoff/game-core';
import { Button, Card, Monogram, Notice, Screen, ScreenHeader, Toggle } from '../components/ui';
import { MicMeter } from '../components/MicMeter';
import { ShareButtons } from '../components/ShareButtons';
import { nativeDriver, prefersReducedMotion, useEntrance } from '../components/motion';
import { colors, fonts, PLAYER_COLORS, radius, space, WIDE_BREAKPOINT } from '../theme';
import { useMicLevel } from '../voice/level';
import { VideoView } from '../video/VideoView';
import type { DuelMedia } from '../video/useDuelMedia';

/** Why the other player is not in the room. */
export type AwayReason = 'invited' | 'declined' | 'waiting' | 'left';

/**
 * Waiting room of a live duel: the two players, who is ready, each player's own camera and microphone
 * (with a camera preview and a microphone level meter), then "Sono pronto". The match starts when both are ready.
 */
export function LobbyScreen({ room, you, media, otherName, away, shareUrl, status, onReady, onReport, onLeave }: {
  room: RoomSnapshot | RedactedSnapshot;
  you: number;
  media: DuelMedia;
  /** Name of the invited friend, before they join. */
  otherName?: string;
  /** Set while the other player is not in the room. */
  away: AwayReason | null;
  /** Link to share when the room was opened without inviting a friend. */
  shareUrl?: string;
  status?: string;
  onReady: () => void;
  onReport?: (reason: string) => Promise<void>;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const me = room.players[you];
  const other = room.players[1 - you];
  const name = other?.name ?? otherName ?? t('lobby.opponent');
  const wide = width >= WIDE_BREAKPOINT;
  const { level, error: meterError } = useMicLevel(media.mic && !me?.ready);

  const videoLine = (() => {
    if (!media.supported) return t('lobby.video.unsupported');
    if (media.allowed === false) return t(`lobby.video.denied.${media.denied}`, { defaultValue: t('lobby.video.denied.other'), name });
    if (media.error === 'camera-denied') return t('lobby.video.blocked');
    if (!other) return media.camera ? t('lobby.video.previewOnly', { name }) : t('lobby.video.offAlone', { name });
    if (media.camera && media.otherCamera) return t('lobby.video.both', { name });
    if (media.camera) return t('lobby.video.onlyMe', { name });
    if (media.otherCamera) return t('lobby.video.onlyOther', { name });
    return t('lobby.video.none', { name });
  })();
  const micLine = (() => {
    if (media.error === 'mic-denied' || meterError) return t('lobby.mic.blocked');
    if (!media.mic) return t('lobby.mic.off');
    if (media.active) return t('lobby.mic.heard', { name });
    return t('lobby.mic.try');
  })();
  const canVideo = media.supported && media.allowed !== false;

  const footer = away === 'declined' ? (
    <>
      <Text style={s.footNote} accessibilityLiveRegion="polite">{t('lobby.declinedNote', { name })}</Text>
      <Button label={t('common.back')} variant="secondary" size="lg" onPress={onLeave} />
    </>
  ) : (
    <>
      <Text style={s.footNote} accessibilityLiveRegion="polite">
        {me?.ready ? (other?.ready ? t('lobby.starting') : t('lobby.waitingReady', { name })) : t('lobby.startsWhenReady')}
      </Text>
      <Button label={me?.ready ? t('lobby.ready') : t('lobby.imReady')} icon={me?.ready ? Check : undefined}
        variant="primary" size="lg" disabled={!!me?.ready || !other} onPress={onReady} />
    </>
  );

  return (
    <Screen footer={footer}>
      <ScreenHeader title={t('lobby.title', { name })} onBack={onLeave} />
      <View style={[s.tiles, wide && { gap: space.lg }]}>
        <Tile index={you} player={me} name={me?.name ?? t('players.you')} label={t('players.you')} stream={media.camera ? media.preview : null}
          mirror camera={media.camera} mic={media.mic} height={wide ? 280 : 200} delay={60} />
        <Tile index={1 - you} player={other} name={name} label={name}
          stream={media.otherCamera && media.active ? media.remote : null} camera={media.otherCamera} mic={!!other?.mic}
          height={wide ? 280 : 200} delay={120} away={away} />
      </View>

      <Entrance delay={180}>
        <Card style={{ gap: space.md }}>
          <SettingRow icon={media.camera ? <Video size={22} color={colors.p2} /> : <VideoOff size={22} color={colors.muted} />}
            title={t('lobby.video.title')} subtitle={videoLine}
            right={canVideo ? <Toggle value={media.camera} label={t('lobby.video.title')} onChange={(v) => void media.setCamera(v)} /> : null} />
          <View style={s.divider} />
          <SettingRow icon={media.mic ? <Mic size={22} color={colors.good} /> : <MicOff size={22} color={colors.muted} />}
            title={t('lobby.mic.title')} subtitle={micLine}
            right={(
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                {media.mic && !me?.ready && <MicMeter level={level} />}
                <Toggle value={media.mic} label={t('lobby.mic.title')} onChange={(v) => void media.setMic(v)} />
              </View>
            )} />
        </Card>
      </Entrance>

      <Entrance delay={240}>
        <View style={s.note}>
          <Text style={s.noteText}>{t('lobby.note')}</Text>
        </View>
      </Entrance>

      {!other && shareUrl && (
        <Card style={{ gap: space.sm }}>
          <ShareButtons url={shareUrl} title={t('share.duelTitle')} message={t('share.duelMsg', { code: room.code })} />
        </Card>
      )}
      {!!status && <Notice tone="error">{status}</Notice>}
      {onReport && other?.uid && <ReportButton name={name} onReport={onReport} />}
    </Screen>
  );
}

function Entrance({ delay, children }: { delay: number; children: ReactNode }) {
  const style = useEntrance(delay);
  return <Animated.View style={style}>{children}</Animated.View>;
}

function SettingRow({ icon, title, subtitle, right }: { icon: ReactNode; title: string; subtitle: string; right: ReactNode }) {
  return (
    <View style={s.row}>
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub} accessibilityLiveRegion="polite">{subtitle}</Text>
      </View>
      {right}
    </View>
  );
}

/** One player: camera (or monogram), name and readiness, small icons when camera or microphone are off. */
function Tile({ index, player, name, label, stream, mirror, camera, mic, height, delay, away }: {
  index: number;
  player?: RoomPlayer;
  name: string;
  label: string;
  stream: MediaStream | null;
  mirror?: boolean;
  camera: boolean;
  mic: boolean;
  height: number;
  delay: number;
  away?: AwayReason | null;
}) {
  const { t } = useTranslation();
  const color = PLAYER_COLORS[index === 1 ? 1 : 0];
  const entrance = useEntrance(delay);
  const here = !!player?.connected;
  const chip = !player
    ? away === 'declined' ? t('lobby.declined', { name }) : away === 'invited' ? t('lobby.invited') : t('lobby.waitingJoin')
    : !here ? t('lobby.disconnected')
      : player.ready ? (mirror ? t('lobby.youReady') : t('lobby.otherReady', { name })) : label;
  return (
    <Animated.View style={[s.tile, { height, borderColor: color, backgroundColor: `${color}1A` }, entrance]}>
      {stream ? (
        <VideoView stream={stream} mirror={mirror} muted style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, s.center]}>
          {player || away === 'invited' ? <Waiting active={!player && away === 'invited'}><Monogram name={name} color={color} size={72} /></Waiting>
            : <Monogram name={name} color={colors.line} size={72} />}
        </View>
      )}
      {player && (
        <View style={s.icons}>
          {!camera && <SmallIcon><VideoOff size={14} color={colors.soft} /></SmallIcon>}
          {!mic && <SmallIcon><MicOff size={14} color={colors.soft} /></SmallIcon>}
        </View>
      )}
      <View style={s.chip}>
        {player?.ready && <Check size={14} color={colors.good} strokeWidth={3} />}
        <Text style={s.chipText} numberOfLines={1}>{chip}</Text>
      </View>
    </Animated.View>
  );
}

function SmallIcon({ children }: { children: ReactNode }) {
  return <View style={s.smallIcon}>{children}</View>;
}

/** Rings that widen around the invited friend's monogram while we wait for them. */
function Waiting({ active, children }: { active: boolean; children: ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active || prefersReducedMotion()) return;
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 1600, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver }));
    loop.start();
    return () => loop.stop();
  }, [active, v]);
  return (
    <View style={s.center}>
      {active && (
        <Animated.View pointerEvents="none" style={[s.ring, {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
        }]} />
      )}
      {children}
    </View>
  );
}

function ReportButton({ name, onReport }: { name: string; onReport: (reason: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!open) return <Button label={t('lobby.report', { name })} icon={Flag} variant="ghost" size="sm" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ gap: space.sm }}>
      <Text style={s.rowTitle}>{t('lobby.reportWhy', { name })}</Text>
      {(['inappropriate', 'minor', 'harassment', 'other'] as const).map((r) => (
        <Button key={r} label={t(`video.reasons.${r}`)} variant="secondary" size="sm" onPress={() => void onReport(r)} />
      ))}
      <Button label={t('common.cancel')} variant="ghost" size="sm" onPress={() => setOpen(false)} />
    </Card>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, borderRadius: radius.xl, borderWidth: 2, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: colors.p2 },
  icons: { position: 'absolute', top: 8, right: 8, flexDirection: 'row', gap: 6 },
  smallIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.scrim, alignItems: 'center', justifyContent: 'center' },
  chip: { position: 'absolute', left: 8, bottom: 8, maxWidth: '92%', minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: colors.scrim, borderRadius: 14, paddingHorizontal: 10 },
  chipText: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 13, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rowTitle: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
  rowSub: { color: colors.soft, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  divider: { height: 1, backgroundColor: colors.line },
  note: { borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, padding: space.md },
  noteText: { color: colors.soft, fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  footNote: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' },
});
