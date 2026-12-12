import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Hash, Plus } from 'lucide-react-native';
import { type Curve, type RedactedSnapshot } from '@lexfaceoff/game-core';
import { Button, Label, Notice, Screen, ScreenHeader, TextField } from '../components/ui';
import type { MatchController, SubmitFeedback } from '../game/controller';
import { connectRoom, type Connection } from '../game/online';
import { devicePlayerId } from '../storage';
import { GameScreen } from './GameScreen';
import { ResultsScreen } from './ResultsScreen';
import { LobbyScreen, type AwayReason } from './LobbyScreen';
import { webBaseUrl } from '../game/challenge';
import { closeInvite, createRoom, getToken, reportUser } from '../game/api';
import { useLiveEvents } from '../live/live';
import { useDuelMedia } from '../video/useDuelMedia';
import { RemoteAudio } from '../video/RemoteAudio';
import { prepareMic, releaseMic } from '../voice';
import { useBackGuard } from '../nav';

/** Invite sent to a friend for this room: cancelled if we leave before they arrive. */
export interface SentInvite { id: number; friend: { id: string; name: string } }

/** Live duel: create or join a room, waiting room, match, rematch. */
export function OnlineScreen({ name, curve, voice, initialCode, invite, onExit }: {
  name: string;
  curve: Curve;
  voice: boolean;
  initialCode?: string;
  invite?: SentInvite;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState(initialCode ?? '');
  const [joined, setJoined] = useState<string | null>(null);
  const [room, setRoom] = useState<RedactedSnapshot | null>(null);
  const [you, setYou] = useState(-1);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState(false);
  const conn = useRef<Connection | null>(null);
  const media = useDuelMedia(conn, room, you);
  const onSignal = useRef(media.onSignal);
  onSignal.current = media.onSignal;

  const join = useCallback(async (c: string) => {
    const pid = await devicePlayerId();
    setJoined(c);
    conn.current?.close();
    const token = await getToken().catch(() => null);
    // The server shows the account name; `name` is only a fallback.
    conn.current = connectRoom(c, pid, name, token, voice, {
      onMessage: (msg) => {
        if (msg.t === 'rtc') onSignal.current(msg.data);
        else if (msg.t === 'room') { setRoom(msg.room); setYou(msg.you); setStatus(''); }
        else if (msg.t === 'error') setStatus(t(`online.errors.${msg.code}`, { defaultValue: t('online.error', { error: msg.code }) }));
      },
      onStatus: (s, detail) => {
        if (s === 'error') setStatus(t('online.error', { error: detail }));
        else if (s === 'open') setStatus('');
      },
    });
  }, [name, t, voice]);

  useEffect(() => () => conn.current?.close(), []);
  useEffect(() => {
    if (initialCode) void join(initialCode);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The invited friend declined: the waiting room says so.
  useLiveEvents((e) => {
    if (e.t === 'invite-closed' && invite && e.id === invite.id && e.reason === 'declined') setDeclined(true);
  });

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
      online: true,
      submit(text, voice = false): SubmitFeedback {
        // Online il client non ha la parola: manda e basta, decide il server (lo stato aggiornato
        // dice l'esito: parola risolta, oppure `wrong` che cresce su un tentativo scritto sbagliato).
        if (!match.word || match.phase !== 'playing' || match.active !== you) return 'ignored';
        c.send({ t: 'submit', text, voice });
        return 'pending';
      },
      quit: () => c.send({ t: 'quit' }),
      resume: () => c.send({ t: 'resume' }),
    };
  }, [match, you]);

  // "Sono pronto" starts the match once both are ready: the microphone permission is asked first, from the tap.
  const sendReady = async () => {
    if (media.mic) await prepareMic();
    conn.current?.send({ t: 'ready' });
  };

  const me = room?.players[you];
  const other = room?.players[1 - you];
  const leave = () => {
    if (invite && !other) void closeInvite(invite.id, 'cancel').catch(() => {});
    conn.current?.close();
    releaseMic();
    onExit();
  };

  // Back leaves the room cleanly (invite withdrawn, microphone released); during the match the
  // match screen asks first.
  useBackGuard(leave);

  const report = async (reason: string) => {
    if (!other?.uid) return;
    try {
      await reportUser(other.uid, reason);
    } finally {
      leave();
    }
  };

  // The other player's video only while their camera is on; their audio plays separately (RemoteAudio).
  const remoteVideo = useMemo(() => {
    const tracks = media.remote?.getVideoTracks() ?? [];
    return media.otherCamera && tracks.length ? new MediaStream(tracks) : null;
  }, [media.remote, media.otherCamera]);
  const audio = <RemoteAudio stream={media.active ? media.remote : null} />;

  // Match in progress: camera and microphone can be paused; the camera only by who started with it on.
  if (ctl && match && match.phase !== 'over') {
    return (
      <>
        {audio}
        <GameScreen ctl={ctl} voice={media.mic} onFinished={() => {}} video={{
          you, local: media.camera ? media.preview : null, remote: remoteVideo,
          camera: media.camera, mic: media.mic,
          supported: true,
          cameraAvailable: media.supported && media.allowed === true && !!me?.cameraInMatch,
          onCamera: () => void media.setCamera(!media.camera),
          onMic: () => void media.setMic(!media.mic),
          onReport: other?.uid ? () => void report('inappropriate') : undefined,
        }} />
      </>
    );
  }

  // Match over: results and rematch
  if (match && match.phase === 'over' && room) {
    return (
      <>
        {audio}
        <ResultsScreen state={match} onHome={leave}
          againLabel={room.tournament ? t('tournaments.continue') : me?.ready ? t('online.rematchWaiting') : t('online.rematch')}
          onAgain={room.tournament ? leave : () => void sendReady()}
          footer={other && !other.connected ? <Notice tone="error">{t('online.opponentLeft')}</Notice> : null} />
      </>
    );
  }

  // Waiting room
  if (joined && room) {
    const away: AwayReason | null = other ? null : declined ? 'declined' : invite ? 'invited' : 'waiting';
    return (
      <>
        {audio}
        <LobbyScreen room={room} you={you} media={media} otherName={invite?.friend.name} away={away}
          shareUrl={invite ? undefined : `${webBaseUrl()}?room=${joined}`} status={status}
          onReady={() => void sendReady()} onReport={report} onLeave={leave} />
      </>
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

  // Create a room or join one by code
  return (
    <Screen>
      <ScreenHeader title={t('onlineMenu.code')} onBack={leave} />
      <Button label={t('online.create')} icon={Plus} variant="primary" onPress={() => void create()} loading={busy} />
      <Label>{t('online.or')}</Label>
      <TextField label={t('online.code')} value={code} autoCapitalize="characters" maxLength={8} style={{ letterSpacing: 4, textAlign: 'center' }}
        onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} onSubmitEditing={() => code.length >= 4 && void join(code)} />
      <Button label={t('online.join')} icon={Hash} variant="secondary" onPress={() => void join(code)} disabled={code.length < 4} />
      {!!status && <Notice tone="error">{status}</Notice>}
    </Screen>
  );
}
