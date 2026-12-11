import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { isCorrect, type Curve, type RoomSnapshot, type SubmitResult } from '@lexfaceoff/game-core';
import { Button, Card, Label, Monogram, Muted, Notice, Screen, ScreenHeader, TextField } from '../components/ui';
import { colors, fonts } from '../theme';
import type { MatchController } from '../game/controller';
import { connectRoom, createRoom, type Connection } from '../game/online';
import { devicePlayerId } from '../storage';
import { GameScreen, PLAYER_COLORS } from './GameScreen';
import { ResultsScreen } from './ResultsScreen';
import { webBaseUrl } from '../game/challenge';
import { ShareButtons } from '../components/ShareButtons';
import { getToken, reportUser } from '../game/api';
import { useDuelVideo } from '../video/useDuelVideo';
import { VideoBar } from '../video/VideoBar';
import { VideoView } from '../video/VideoView';
import { prepareMic, releaseMic } from '../voice';

/** Duello online: crea o entra in una stanza, sala d'attesa, partita, rivincita. */
export function OnlineScreen({ name, curve, voice, initialCode, onName, onExit }: {
  name: string;
  curve: Curve;
  voice: boolean;
  initialCode?: string;
  onName: (n: string) => void;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState(initialCode ?? '');
  const [joined, setJoined] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [you, setYou] = useState(-1);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const conn = useRef<Connection | null>(null);
  const video = useDuelVideo(conn, room, you);
  const onSignal = useRef(video.onSignal);
  onSignal.current = video.onSignal;

  const join = useCallback(async (c: string) => {
    const pid = await devicePlayerId();
    setJoined(c);
    conn.current?.close();
    const token = await getToken().catch(() => null);
    conn.current = connectRoom(c, pid, name || t('players.guest', { n: parseInt(pid.slice(0, 4), 36) % 1000 }), token, {
      onMessage: (msg) => {
        if (msg.t === 'rtc') onSignal.current(msg.data);
        else if (msg.t === 'room') { setRoom(msg.room); setYou(msg.you); setStatus(''); }
        else if (msg.t === 'error') setStatus(t('online.error', { error: msg.code }));
      },
      onStatus: (s, detail) => {
        if (s === 'connecting') setStatus(t('online.connecting'));
        else if (s === 'error') setStatus(t('online.error', { error: detail }));
        else if (s === 'open') setStatus('');
      },
    });
  }, [name, t]);

  useEffect(() => () => conn.current?.close(), []);
  useEffect(() => {
    if (initialCode) void join(initialCode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    setBusy(true);
    try {
      const c = await createRoom(curve);
      setCode(c);
      await join(c);
    } catch (e) {
      setStatus(t('online.error', { error: String((e as Error).message) }));
    } finally {
      setBusy(false);
    }
  };

  const match = room?.match ?? null;
  const ctl = useMemo<MatchController | null>(() => {
    if (!match) return null;
    const c = conn.current!;
    return {
      state: match,
      now: () => Date.now() + c.offset(),
      local: [you],
      submit(text): SubmitResult {
        // Controllo locale immediato; il server decide comunque con il suo orologio.
        const w = match.word?.quiz;
        if (!w || match.phase !== 'playing' || match.active !== you) return 'ignored';
        c.send({ t: 'submit', text });
        return isCorrect(text, w.word, { accepted: w.accepted }) ? 'correct' : 'wrong';
      },
      quit: () => c.send({ t: 'quit' }),
    };
  }, [match, you]);

  // "Pronto" fa partire la partita quando lo sono tutti: il permesso del microfono si chiede prima.
  const sendReady = async () => {
    if (voice) await prepareMic();
    conn.current?.send({ t: 'ready' });
  };

  const link = joined ? `${webBaseUrl()}?stanza=${joined}` : '';

  const leave = () => {
    conn.current?.close();
    releaseMic();
    onExit();
  };

  // Partita in corso
  if (ctl && match && match.phase !== 'over') {
    const opponentUid = room?.players[1 - you]?.uid;
    return (
      <GameScreen ctl={ctl} voice={voice} onFinished={() => {}} video={{
        you, local: video.local, remote: video.remote,
        camera: video.wants && video.camera, mic: video.mic,
        supported: video.supported && !video.denied,
        onCamera: () => (video.active ? video.setCamera(!video.camera) : video.toggle()),
        onMic: () => video.setMic(!video.mic),
        onReport: opponentUid ? () => { if (video.wants) video.toggle(); void reportUser(opponentUid, 'inappropriate').catch(() => {}); } : undefined,
      }} />
    );
  }

  const me = room?.players[you];
  // Fine partita: risultati e rivincita
  if (match && match.phase === 'over' && room) {
    const other = room.players[1 - you];
    return (
      <ResultsScreen state={match} onHome={leave}
        againLabel={me?.ready ? t('online.rematchWaiting') : t('online.rematch')}
        onAgain={() => void sendReady()}
        footer={other && !other.connected ? <Notice tone="error">{t('online.opponentLeft')}</Notice> : null} />
    );
  }

  // Waiting room (the full lobby with presence and video choice comes from the lobby work).
  if (joined && room) {
    return (
      <Screen footer={<Button variant="primary" size="lg" label={me?.ready ? t('online.ready') : t('online.imReady')} disabled={me?.ready}
        onPress={() => void sendReady()} />}>
        <ScreenHeader title={t('online.title')} onBack={leave} />
        <Card style={{ alignItems: 'center', gap: 4 }}>
          <Label style={{ marginTop: 0 }}>{t('online.code')}</Label>
          <Text style={styles.code} selectable>{joined}</Text>
        </Card>
        {room.players.length < 2 && <ShareButtons url={link} title={t('share.duelTitle')} message={t('share.duelMsg', { code: joined })} />}
        {room.players.map((p, i) => (
          <Card key={p.pid} style={styles.player}>
            <Monogram name={p.name} color={PLAYER_COLORS[i]} />
            <Text style={[styles.playerName, { color: PLAYER_COLORS[i] }]} numberOfLines={1}>{p.name}{i === you ? ` (${t('players.you')})` : ''}</Text>
            <Text style={[styles.state, p.ready && { color: colors.good }]}>
              {!p.connected ? t('online.offline') : p.ready ? t('online.ready') : t('online.notReady')}
            </Text>
          </Card>
        ))}
        {room.players.length < 2 && <Notice>{t('online.waiting', { code: joined })}</Notice>}
        <VideoBar video={video} opponentUid={room.players[1 - you]?.uid} />
        {video.active && (
          <View style={{ flexDirection: 'row', gap: 8, height: 160 }}>
            <VideoView stream={video.local} mirror muted style={{ flex: 1, borderRadius: 12 }} />
            <VideoView stream={video.remote} style={{ flex: 1, borderRadius: 12 }} />
          </View>
        )}
        {!!status && <Notice tone="error">{status}</Notice>}
      </Screen>
    );
  }

  if (joined) {
    return (
      <Screen>
        <ScreenHeader title={t('online.title')} onBack={() => { conn.current?.close(); setJoined(null); setStatus(''); }} />
        <Notice tone={status ? 'error' : 'info'}>{status || t('online.connecting')}</Notice>
      </Screen>
    );
  }

  // Create or join a room by code
  return (
    <Screen>
      <ScreenHeader title={t('onlineMenu.code')} onBack={leave} />
      <TextField label={t('players.name')} value={name} onChangeText={onName} maxLength={20} placeholder={t('players.you')} />
      <Button variant="primary" size="lg" label={t('online.create')} onPress={create} loading={busy} />
      <Muted style={{ textAlign: 'center' }}>{t('online.or')}</Muted>
      <TextField label={t('online.code')} style={styles.codeInput} value={code} autoCapitalize="characters" maxLength={8}
        onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
      <Button label={t('online.join')} onPress={() => void join(code)} disabled={code.length < 4} />
      {!!status && <Notice tone="error">{status}</Notice>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  code: { color: colors.accentText, fontFamily: fonts.displayHeavy, fontSize: 36, letterSpacing: 6 },
  codeInput: { letterSpacing: 4, textAlign: 'center', fontFamily: fonts.display, fontSize: 20 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  playerName: { flex: 1, fontFamily: fonts.display, fontSize: 17 },
  state: { color: colors.muted, fontFamily: fonts.body, fontSize: 13 },
});
