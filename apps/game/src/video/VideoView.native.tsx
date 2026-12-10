import { View, type ViewStyle } from 'react-native';
import { RTCView, type MediaStream } from 'react-native-webrtc';

/** Mostra uno stream video nell'app nativa. `mirror` per la propria camera. */
export function VideoView({ stream, mirror, style }: { stream: unknown; mirror?: boolean; muted?: boolean; style?: ViewStyle }) {
  if (!stream) return <View style={[{ backgroundColor: '#000' }, style]} />;
  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      <RTCView streamURL={(stream as MediaStream).toURL()} objectFit="cover" mirror={!!mirror} style={{ flex: 1 }} zOrder={0} />
    </View>
  );
}
