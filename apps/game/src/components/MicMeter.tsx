import { View } from 'react-native';
import { colors } from '../theme';

const BARS = [0.35, 0.6, 1, 0.6, 0.35];

/** Five bars that follow the microphone level (0..1): a quick way to try the microphone. */
export function MicMeter({ level, active = true }: { level: number; active?: boolean }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 20 }}>
      {BARS.map((w, i) => {
        const h = active ? Math.max(0.18, Math.min(1, level * (0.55 + w))) : 0.18;
        return <View key={i} style={{ width: 4, height: 20 * h, borderRadius: 2, backgroundColor: active ? colors.good : colors.line }} />;
      })}
    </View>
  );
}
