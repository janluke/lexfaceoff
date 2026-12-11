import { createElement, useEffect, useRef } from 'react';

/** Plays the other player's audio in the browser, whether their camera is on or not (videos are always muted). */
export function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return createElement('audio', { ref, autoPlay: true, style: { display: 'none' } });
}
