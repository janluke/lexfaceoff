import { useEffect, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react-native';
import { NAME_MAX_LENGTH, normalizeName } from '@lexfaceoff/game-core';
import { Body, Button, IconButton, Muted, Notice, TextField, Title } from '../components/ui';
import { colors, CONTENT_MAX_WIDTH, fonts, radius, space } from '../theme';
import { googleSignInUrl, serverInfo, signIn, signUp, updateProfile, type Me } from '../game/api';
import { BirthDateField } from './BirthDateField';
import { birthIso, type BirthParts } from './birthdate';
import { accountErrorText } from './errors';

export type SheetMode = 'signup' | 'signin' | 'complete';

/**
 * "Crea il tuo profilo": shown before entering anything online. Three modes:
 * new profile (name, email or Google, birth date), sign in, and complete (birth date
 * missing after a Google sign-up). `onDone` gets the account; `onCancel` leaves the player where they were.
 */
export function AccountSheet({ visible, initialMode, me, onDone, onCancel, beforeGoogle }: {
  visible: boolean;
  initialMode: SheetMode;
  me: Me | null;
  onDone: () => Promise<void>;
  onCancel: () => void;
  /** Called right before leaving the page for Google, to remember where to come back. */
  beforeGoogle: () => void;
}) {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const wide = width >= 720;
  const [mode, setMode] = useState<SheetMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birth, setBirth] = useState<BirthParts>({ day: '', month: '', year: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [google, setGoogle] = useState(false);
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setMode(initialMode);
    setError('');
    setTried(false);
    setPassword('');
    if (initialMode === 'complete' && me) setName(me.name);
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start();
    if (Platform.OS === 'web') serverInfo().then((i) => setGoogle(!!i.google), () => setGoogle(false));
  }, [visible, initialMode, me, slide]);

  const iso = birthIso(birth);
  const cleanName = normalizeName(name);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const valid = mode === 'signin' ? emailOk && password.length > 0
    : mode === 'complete' ? !!cleanName && !!iso
      : !!cleanName && emailOk && password.length >= 8 && !!iso;

  const submit = async () => {
    setTried(true);
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'signin') await signIn(email.trim(), password);
      else if (mode === 'signup') await signUp({ email: email.trim(), password, name: cleanName!, birthDate: iso! });
      else await updateProfile({ birthDate: iso!, ...(cleanName !== me?.name ? { name: cleanName! } : {}) });
      await onDone();
    } catch (e) {
      setError(accountErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const withGoogle = async () => {
    setBusy(true);
    try {
      beforeGoogle();
      location.assign(await googleSignInUrl(location.href));
    } catch (e) {
      setError(accountErrorText(e, t));
      setBusy(false);
    }
  };

  const fieldError = (ok: boolean) => tried && !ok;
  const title = mode === 'signin' ? t('account.sheet.signInTitle') : mode === 'complete' ? t('account.sheet.completeTitle') : t('account.sheet.title');
  const intro = mode === 'signin' ? t('account.sheet.signInIntro') : mode === 'complete' ? t('account.sheet.completeIntro') : t('account.sheet.intro');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[s.backdrop, wide && { justifyContent: 'center' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel={t('common.close')} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', alignItems: 'center' }}>
          <Animated.View accessibilityViewIsModal
            style={[s.sheet, wide ? s.dialog : s.bottom, {
              opacity: slide,
              transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [wide ? 16 : 60, 0] }) }],
            }]}>
            <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
              <View style={s.head}>
                <Title style={{ flex: 1, fontSize: 24 }}>{title}</Title>
                <IconButton icon={X} label={t('common.close')} onPress={onCancel} />
              </View>
              <Muted>{intro}</Muted>

              {mode !== 'complete' && google && (
                <>
                  <Button label={t('account.sheet.google')} variant="secondary" onPress={() => void withGoogle()} disabled={busy} />
                  <View style={s.or}><View style={s.rule} /><Muted style={{ fontSize: 13 }}>{t('account.sheet.or')}</Muted><View style={s.rule} /></View>
                </>
              )}

              {mode !== 'signin' && (
                <TextField label={t('account.fields.name')} accessibilityLabel={t('account.fields.name')} value={name} onChangeText={setName} maxLength={NAME_MAX_LENGTH}
                  autoComplete="nickname" autoCapitalize="words" returnKeyType="next"
                  style={fieldError(!!cleanName) ? { borderColor: colors.bad } : undefined} />
              )}
              {mode !== 'complete' && (
                <>
                  <TextField label={t('account.fields.email')} accessibilityLabel={t('account.fields.email')} value={email} onChangeText={setEmail} autoCapitalize="none"
                    keyboardType="email-address" autoComplete="email" inputMode="email" returnKeyType="next"
                    style={fieldError(emailOk) ? { borderColor: colors.bad } : undefined} />
                  <TextField label={mode === 'signup' ? t('account.fields.newPassword') : t('account.fields.password')}
                    accessibilityLabel={t('account.fields.password')} value={password}
                    onChangeText={setPassword} secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    onSubmitEditing={mode === 'signin' ? () => void submit() : undefined}
                    style={fieldError(mode === 'signin' ? password.length > 0 : password.length >= 8) ? { borderColor: colors.bad } : undefined} />
                </>
              )}
              {mode !== 'signin' && (
                <>
                  <BirthDateField value={birth} onChange={setBirth} error={fieldError(!!iso)} />
                  <Muted style={{ fontSize: 13 }}>{t('account.birth.why')}</Muted>
                </>
              )}

              {tried && !valid && !error && <Notice tone="error">{t('account.errors.checkFields')}</Notice>}
              {!!error && <Notice tone="error">{error}</Notice>}

              <Button size="lg" variant="primary" loading={busy} onPress={() => void submit()}
                label={mode === 'signin' ? t('account.sheet.signInSubmit') : mode === 'complete' ? t('account.sheet.completeSubmit') : t('account.sheet.submit')} />

              {mode !== 'complete' && (
                <Pressable accessibilityRole="button" onPress={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setTried(false); }}
                  style={s.switch}>
                  <Body style={{ textAlign: 'center', fontSize: 15 }}>
                    {mode === 'signin' ? t('account.sheet.noAccount') : t('account.sheet.haveAccount')}{' '}
                    <Body style={{ color: colors.accentText, fontFamily: fonts.bodySemi, fontSize: 15 }}>
                      {mode === 'signin' ? t('account.sheet.toSignUp') : t('account.sheet.toSignIn')}
                    </Body>
                  </Body>
                </Pressable>
              )}
            </ScrollView>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, backgroundColor: colors.bg, borderColor: colors.line, borderWidth: 1, maxHeight: '94%' },
  bottom: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderBottomWidth: 0 },
  dialog: { borderRadius: radius.xl },
  content: { padding: space.xl, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  rule: { flex: 1, height: 1, backgroundColor: colors.line },
  switch: { minHeight: 44, justifyContent: 'center' },
});
