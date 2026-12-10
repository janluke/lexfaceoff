// Nell'app nativa il video richiede react-native-webrtc (build personalizzata): per ora non disponibile.
import type { CallCallbacks, VideoCall } from './types';

export const videoSupported = false;

export async function startCall(_opts: { polite: boolean; iceServers: unknown[] } & CallCallbacks): Promise<VideoCall> {
  throw new Error('video non disponibile nell\'app per ora');
}
