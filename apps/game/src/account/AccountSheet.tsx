import { useEffect, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react-native';
import { ageOn, normalizeUsername } from '@lexfaceoff/game-core';
import { Body, Button, IconButton, Muted, Notice, TextField, Title } from '../components/ui';
import { colors, CONTENT_MAX_WIDTH, fonts, overlay, radius, space } from '../theme';
import { googleSignInUrl, serverInfo, signIn, signUp, updateProfile, type Me } from '../game/api';
import { BirthDateField } from './BirthDateField';
import { GoogleButton } from './GoogleButton';
import { UsernameField, type UsernameState } from './UsernameField';
import { birthIso, type BirthParts } from './birthdate';
import { accountErrorText } from './errors';
import { playSound } from '../sound';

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
  const { width, height } = useWindowDimensions();
  const wide = width >= 720;
  // Explicit pixel cap: the dialog grows with its content and only scrolls when the window is too short.
  const maxHeight = wide ? height - 2 * DIALOG_MARGIN : height - SHEET_TOP_GAP;
  const [mode, setMode] = useState<SheetMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [birth, setBirth] = useState<BirthParts>({ day: '', month: '', year: '' });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  /** Web only: null while asking the server, then whether Google sign-in is configured there. */
  const [google, setGoogle] = useState<boolean | null>(null);
  const slide = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!visible) return;
    setMode(initialMode);
    setError('');
    setTried(false);
    setPassword('');
    setGoogleBusy(false);
    // A Google account starts with a placeholder name: the field starts empty then.
    setName(initialMode === 'complete' && me && normalizeUsername(me.name) ? me.name : '');
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: 260, useNativeDriver: Platform.OS !== 'web' }).start();
    if (Platform.OS === 'web') serverInfo().then((i) => setGoogle(!!i.google), () => setGoogle(false));
  }, [visible, initialMode, me, slide]);

  const iso = birthIso(birth);
  const cleanName = normalizeUsername(name);
  const [nameState, setNameState] = useState<UsernameState>('empty');
  // Taken names block the form; if the check itself fails the server still has the last word.
  const nameOk = !!cleanName && nameState !== 'taken';
  // In "complete" mode ask only for what is missing (username, birth date or both).
  const needsName = mode === 'signup' || (mode === 'complete' && !normalizeUsername(me?.name));
  const needsBirth = mode === 'signup' || (mode === 'complete' && ageOn(me?.birthDate) === null);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const valid = mode === 'signin' ? emailOk && password.length > 0
    : mode === 'complete' ? (!needsName || nameOk) && (!needsBirth || !!iso)
      : nameOk && emailOk && password.length >= 8 && !!iso;

  const submit = async () => {
    setTried(true);
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'signin') await signIn(email.trim(), password);
      else if (mode === 'signup') await signUp({ email: email.trim(), password, name: cleanName!, birthDate: iso! });
      else await updateProfile({ ...(needsBirth ? { birthDate: iso! } : {}), ...(needsName ? { name: cleanName! } : {}) });
      await onDone();
    } catch (e) {
      setError(accountErrorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const withGoogle = async () => {
    setBusy(true);
    setGoogleBusy(true);
    try {
      beforeGoogle();
      location.assign(await googleSignInUrl(location.href));
    } catch (e) {
      setError(accountErrorText(e, t));
      setBusy(false);
      setGoogleBusy(false);
    }
  };

  const fieldError = (ok: boolean) => tried && !ok;
  const title = mode === 'signin' ? t('account.sheet.signInTitle') : mode === 'complete' ? t('account.sheet.completeTitle') : t('account.sheet.title');
  const intro = mode === 'signin' ? t('account.sheet.signInIntro')
    : mode === 'complete' ? t(needsName && needsBirth ? 'account.sheet.completeIntroBoth' : needsName ? 'account.sheet.completeIntroName' : 'account.sheet.completeIntro')
      : t('account.sheet.intro');

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={[s.backdrop, wide && { justifyContent: 'center' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel={t('common.close')} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ width: '100%', alignItems: 'center' }}>
          <Animated.View accessibilityViewIsModal
            style={[s.sheet, wide ? s.dialog : s.bottom, { maxHeight }, {
              opacity: slide,
              transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [wide ? 16 : 60, 0] }) }],
            }]}>
            <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
              <View style={s.head}>
                <Title style={{ flex: 1, fontSize: 24 }}>{title}</Title>
                <IconButton icon={X} label={t('common.close')} onPress={onCancel} />
              </View>
              <Muted style={s.intro}>{intro}</Muted>

              {mode !== 'complete' && Platform.OS === 'web' && (
                <View style={s.google}>
                  <GoogleButton label={t('account.sheet.google')} onPress={() => void withGoogle()}
                    disabled={busy || google !== true} loading={busy && google === true && googleBusy} />
                  {google === false && <Muted style={s.note}>{t('account.sheet.googleUnavailable')}</Muted>}
                  <View style={s.or}><View style={s.rule} /><Muted style={s.note}>{t('account.sheet.orEmail')}</Muted><View style={s.rule} /></View>
                </View>
              )}

              {needsName && (
                <UsernameField value={name} onChange={setName} onState={setNameState} error={tried && !nameOk}
                  current={normalizeUsername(me?.name) ? me?.name : null} />
              )}
              {mode !== 'complete' && (
                // Email and password side by side in the desktop dialog, so a laptop screen fits it without scrolling.
                <View style={wide ? s.pair : s.stack}>
                  <TextField containerStyle={wide && s.half} label={t('account.fields.email')} accessibilityLabel={t('account.fields.email')} value={email} onChangeText={setEmail} autoCapitalize="none"
                    keyboardType="email-address" autoComplete="email" inputMode="email" returnKeyType="next"
                    style={fieldError(emailOk) ? { borderColor: colors.bad } : undefined} />
                  <TextField containerStyle={wide && s.half} label={mode === 'signup' ? t('account.fields.newPassword') : t('account.fields.password')}
                    accessibilityLabel={t('account.fields.password')} value={password}
                    onChangeText={setPassword} secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    onSubmitEditing={mode === 'signin' ? () => void submit() : undefined}
                    style={fieldError(mode === 'signin' ? password.length > 0 : password.length >= 8) ? { borderColor: colors.bad } : undefined} />
                </View>
              )}
              {needsBirth && (
                <>
                  <BirthDateField value={birth} onChange={setBirth} error={fieldError(!!iso)} />
                  <Muted style={[s.note, { marginTop: -space.xs }]}>{t('account.birth.why')}</Muted>
                </>
              )}

              {tried && !valid && !error && <Notice tone="error">{t('account.errors.checkFields')}</Notice>}
              {!!error && <Notice tone="error">{error}</Notice>}

              <Button size="lg" variant="primary" loading={busy} onPress={() => void submit()}
                label={mode === 'signin' ? t('account.sheet.signInSubmit') : mode === 'complete' ? t('account.sheet.completeSubmit') : t('account.sheet.submit')} />

              {mode !== 'complete' && (
                <Pressable accessibilityRole="button" onPress={() => { playSound('click'); setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setTried(false); }}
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

/** Space kept around the centred dialog on wide screens, and above the bottom sheet on phones. */
const DIALOG_MARGIN = 32;
const SHEET_TOP_GAP = 24;

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: overlay.scrim, justifyContent: 'flex-end', alignItems: 'center', ...overlay.blur },
  // Raised surface: lighter than the page, a brighter rim and a deep shadow so it reads above the dimmed screen.
  sheet: {
    width: '100%', maxWidth: CONTENT_MAX_WIDTH, backgroundColor: colors.panelHigh, borderColor: overlay.rim, borderWidth: 1,
    overflow: 'hidden', ...overlay.shadow,
  },
  bottom: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, borderBottomWidth: 0 },
  dialog: { borderRadius: radius.xl, maxWidth: 600 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  pair: { flexDirection: 'row', gap: space.md },
  stack: { gap: space.md },
  half: { flex: 1 },
  content: { padding: space.xl, gap: space.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: -space.sm },
  intro: { marginBottom: space.xs },
  google: { gap: space.md },
  note: { fontSize: 13, lineHeight: 18 },
  or: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.xs },
  rule: { flex: 1, height: 1, backgroundColor: colors.line },
  switch: { minHeight: 44, justifyContent: 'center' },
});
