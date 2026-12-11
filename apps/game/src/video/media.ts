// Own camera and microphone for the live duel: preview in the waiting room and tracks for the call.
// Same code in the browser and on Android (react-native-webrtc registers the same globals, see index.native.ts).

export type MediaKind = 'audio' | 'video';

const CONSTRAINTS: Record<MediaKind, MediaStreamConstraints> = {
  video: { video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } },
  audio: { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } },
};

/** Thrown when the user (or the system) refuses the camera or the microphone. */
export class MediaDenied extends Error {
  constructor(public kind: MediaKind) {
    super(`${kind}-denied`);
  }
}

/**
 * The own camera and microphone tracks. Each one is opened only while it is on and fully stopped when turned off,
 * so the camera light goes out. Listeners hear about every change (the call swaps its tracks, the preview re-renders).
 */
export class LocalMedia {
  private tracks: Record<MediaKind, MediaStreamTrack | null> = { audio: null, video: null };
  private pending: Partial<Record<MediaKind, Promise<void>>> = {};
  private listeners = new Set<() => void>();
  private closed = false;
  /** Stream with the camera only, for the preview (never the own audio: it would echo). */
  preview: MediaStream | null = null;

  track(kind: MediaKind) {
    return this.tracks[kind];
  }

  onChange(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Turns a device on or off; resolves when done. Throws MediaDenied if permission is refused. */
  async set(kind: MediaKind, on: boolean): Promise<void> {
    await this.pending[kind];
    if (this.closed || on === !!this.tracks[kind]) return;
    if (!on) {
      this.tracks[kind]!.stop();
      this.tracks[kind] = null;
      this.changed();
      return;
    }
    const p = (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS[kind]);
      } catch {
        throw new MediaDenied(kind);
      }
      const track = kind === 'audio' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (!track) throw new MediaDenied(kind);
      if (this.closed) return void track.stop();
      this.tracks[kind] = track;
      this.changed();
    })();
    this.pending[kind] = p.catch(() => {});
    await p;
  }

  close() {
    this.closed = true;
    for (const k of ['audio', 'video'] as const) this.tracks[k]?.stop();
    this.tracks = { audio: null, video: null };
    this.changed();
    this.listeners.clear();
  }

  private changed() {
    const v = this.tracks.video;
    this.preview = v ? new MediaStream([v]) : null;
    this.listeners.forEach((l) => l());
  }
}
