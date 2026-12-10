import { createElement, useEffect, useRef } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';

/** Mostra uno stream video (solo web per ora). `mirror` per la propria camera. */
export function VideoView({ stream, mirror, muted, style }: { stream: unknown; mirror?: boolean; muted?: boolean; style?: ViewStyle }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = (stream as MediaStream) ?? null;
  }, [stream]);
  if (Platform.OS !== 'web' || !stream) return <View style={[{ backgroundColor: '#000' }, style]} />;
  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      {createElement('video', {
        ref, autoPlay: true, playsInline: true, muted: !!muted,
        style: { width: '100%', height: '100%', objectFit: 'cover', transform: mirror ? 'scaleX(-1)' : undefined },
      })}
    </View>
  );
}
