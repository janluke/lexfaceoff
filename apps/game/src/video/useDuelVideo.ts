import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomSnapshot } from '@lexfaceoff/game-core';
import type { Connection } from '../game/online';
import { turnServers } from '../game/api';
import { startCall, videoSupported } from '.';
import type { CallState, VideoCall } from './types';

const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

/**
 * Video del duello: si accende solo se entrambi lo chiedono e il server lo permette
 * (account maggiorenni, amici, nessun blocco). Spento di default.
 */
export function useDuelVideo(conn: React.RefObject<Connection | null>, room: RoomSnapshot | null, you: number) {
  const [local, setLocal] = useState<unknown>(null);
  const [remote, setRemote] = useState<unknown>(null);
  const [state, setState] = useState<CallState>('idle');
  const [error, setError] = useState('');
  const [mic, setMicState] = useState(true);
  const [camera, setCameraState] = useState(true);
  const call = useRef<VideoCall | null>(null);
  const pending = useRef<unknown[]>([]);
  const active = !!room?.videoActive && you >= 0;
  const wants = !!room?.players[you]?.wantsVideo;

  useEffect(() => {
    if (!active || !videoSupported) return;
    let cancelled = false;
    (async () => {
      const ice = await turnServers().then((r) => r.iceServers, () => STUN);
      if (cancelled) return;
      const c = await startCall({
        polite: you === 1,
        iceServers: ice,
        onLocal: setLocal,
        onRemote: setRemote,
        onState: (s, d) => { setState(s); if (d) setError(d); },
        signal: (data) => conn.current?.send({ t: 'rtc', data }),
      });
      if (cancelled) return c.stop();
      call.current = c;
      for (const m of pending.current.splice(0)) c.handle(m);
    })().catch((e) => { setState('failed'); setError(String(e?.message ?? e)); });
    return () => {
      cancelled = true;
      call.current?.stop();
      call.current = null;
      pending.current = [];
    };
  }, [active, you, conn]);

  /** Da chiamare per ogni messaggio 'rtc' ricevuto dalla stanza. */
  const onSignal = useCallback((data: unknown) => {
    if (call.current) call.current.handle(data);
    else pending.current.push(data);
  }, []);

  const toggle = useCallback(() => {
    conn.current?.send({ t: 'video', on: !wants });
  }, [conn, wants]);

  return {
    supported: videoSupported,
    wants, active, state, error, local, remote, mic, camera,
    denied: room?.videoDenied ?? null,
    onSignal, toggle,
    setMic: (on: boolean) => { call.current?.setMic(on); setMicState(on); },
    setCamera: (on: boolean) => { call.current?.setCamera(on); setCameraState(on); },
  };
}

export type DuelVideo = ReturnType<typeof useDuelVideo>;
