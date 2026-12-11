import { useState } from 'react';
import { Linking, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, fonts, radius } from '../theme';
import { playSound } from '../sound';

/**
 * Inviti per chi non ha l'app: WhatsApp, Telegram, condivisione di sistema e copia del link,
 * con un messaggio già scritto. Il link apre il gioco nel browser, da ospite, senza installare niente.
 */
export function ShareButtons({ url, message, title }: { url: string; message: string; title?: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const text = `${message}\n${url}`;
  const canNativeShare = Platform.OS !== 'web' || typeof (navigator as Navigator & { share?: unknown }).share === 'function';

  const open = (u: string) => {
    if (Platform.OS === 'web') window.open(u, '_blank', 'noopener');
    else void Linking.openURL(u);
  };
  const copy = async () => {
    if (Platform.OS === 'web') await navigator.clipboard.writeText(text).catch(() => {});
    else await Share.share({ message: text });
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const share = async () => {
    if (Platform.OS === 'web') await (navigator as Navigator).share({ title, text: message, url }).catch(() => {});
    else await Share.share({ message: text, title });
  };

  return (
    <View style={styles.wrap}>
      {title && <Text style={styles.title}>{title}</Text>}
      <View style={styles.row}>
        <Btn label="WhatsApp" color="#25D366" onPress={() => open(`https://wa.me/?text=${encodeURIComponent(text)}`)} />
        <Btn label="Telegram" color="#2AABEE" onPress={() => open(`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(message)}`)} />
        {canNativeShare && <Btn label={t('share.other')} onPress={share} />}
        <Btn label={copied ? t('share.copied') : t('share.copy')} onPress={copy} />
      </View>
    </View>
  );
}

function Btn({ label, onPress, color }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={() => { playSound('click'); onPress(); }} accessibilityRole="button" style={({ pressed }) => [styles.btn, color && { borderColor: color }, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.label, color && { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  title: { color: colors.muted, fontSize: 13, fontFamily: fonts.bodySemi },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { flexGrow: 1, minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
    backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.text, fontSize: 15, fontFamily: fonts.bodySemi },
});
