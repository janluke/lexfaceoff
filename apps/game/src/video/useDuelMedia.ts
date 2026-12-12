import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { callActive, type RedactedSnapshot, type RoomSnapshot } from '@lexfaceoff/game-core';
import type { Connection } from '../game/online';
import { turnServers } from '../game/api';
import { prepareMic } from '../voice';
import { LocalMedia, MediaDenied, startCall, videoSupported } from '.';
import type { CallState, VideoCall } from './types';

const STUN: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export type MediaError = 'camera-denied' | 'mic-denied' | null;

/**
 * Camera and microphone of the live duel. Each player decides for themselves (the room keeps the choice):
 * the camera is off by default, the microphone follows the "voice answers" setting.
 * The call starts as soon as it is allowed (adult friends, no block) and at least one camera is on:
 * who turns nothing on still sees and hears the other.
 */
export function useDuelMedia(conn: React.RefObject<Connection | null>, room: RoomSnapshot | RedactedSnapshot | null, you: number) {
  const media = useRef<LocalMedia | null>(null);
  media.current ??= new LocalMedia();
  const local = media.current;
  const preview = useSyncExternalStore(
    useCallback((cb) => local.onChange(cb), [local]),
    () => local.preview,
  );
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [state, setState] = useState<CallState>('idle');
  const [error, setError] = useState<MediaError>(null);
  const call = useRef<VideoCall | null>(null);
  const pending = useRef<unknown[]>([]);

  const me = you >= 0 ? room?.players[you] : undefined;
  const other = you >= 0 ? room?.players[1 - you] : undefined;
  const active = !!room && you >= 0 && videoSupported && callActive(room);
  const camera = !!me?.camera;
  const mic = !!me?.mic;

  // Own devices follow the room: camera for preview and call, microphone audio only for the call
  // (voice answers open their own capture).
  useEffect(() => {
    local.set('video', camera).catch((e) => {
      if (e instanceof MediaDenied) {
        setError('camera-denied');
        conn.current?.send({ t: 'media', camera: false });
      }
    });
  }, [camera, local, conn]);
  useEffect(() => {
    local.set('audio', active && mic).catch(() => {
      // The call goes on without our audio; voice answers report their own errors.
    });
  }, [active, mic, local]);

  useEffect(() => () => local.close(), [local]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    (async () => {
      const ice = await turnServers().then((r) => r.iceServers, () => STUN);
      if (cancelled) return;
      const c = startCall({
        polite: you === 1,
        iceServers: ice,
        media: local,
        onRemote: setRemote,
        onState: setState,
        signal: (data) => conn.current?.send({ t: 'rtc', data }),
      });
      call.current = c;
      for (const m of pending.current.splice(0)) c.handle(m);
    })().catch(() => setState('failed'));
    return () => {
      cancelled = true;
      call.current?.stop();
      call.current = null;
      pending.current = [];
      setRemote(null);
    };
  }, [active, you, conn, local]);

  /** To be called for every 'rtc' message from the room. */
  const onSignal = useCallback((data: unknown) => {
    if (call.current) call.current.handle(data);
    else pending.current.push(data);
  }, []);

  const setCamera = useCallback(async (on: boolean) => {
    setError(null);
    if (on) {
      try {
        // Ask for the camera here, from the tap, before telling the other player.
        await local.set('video', true);
      } catch {
        setError('camera-denied');
        return;
      }
    }
    conn.current?.send({ t: 'media', camera: on });
  }, [conn, local]);

  const setMic = useCallback(async (on: boolean) => {
    setError(null);
    if (on && (await prepareMic()) === 'denied') {
      setError('mic-denied');
      return;
    }
    conn.current?.send({ t: 'media', mic: on });
  }, [conn]);

  return {
    supported: videoSupported,
    /** null = not decided yet (the other player has not arrived). */
    allowed: room?.avAllowed ?? null,
    denied: room?.avDenied ?? null,
    active, state, error, preview, remote,
    camera, mic,
    otherCamera: !!other?.camera,
    otherMic: !!other?.mic,
    onSignal, setCamera, setMic,
  };
}

export type DuelMedia = ReturnType<typeof useDuelMedia>;
