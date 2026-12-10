import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { VideoView } from '../video/VideoView';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  currentMask, findAnswerInTranscript, normalizeWord, playerScore, remainingMs, type MatchState,
} from '@lexfaceoff/game-core';
import type { MatchController } from '../game/controller';
import { Clock } from '../components/Clock';
import { Keyboard } from '../components/Keyboard';
import { WordCells } from '../components/WordCells';
import { colors } from '../theme';
import { hintsForQuiz, openVoice, voiceSupported } from '../voice';
import { MIC_DENIED, type VoiceSession, type VoiceStatus } from '../voice/types';

export const PLAYER_COLORS = [colors.accent, colors.p2];

export function GameScreen({ ctl, voice, onFinished, header, video, extra }: {
  ctl: MatchController;
  /** Video del duello: stream locale e dell'avversario, indice di questo giocatore. */
  video?: { local: unknown; remote: unknown; you: number } | null;
  /** Comandi aggiuntivi sotto gli orologi (es. video). */
  extra?: React.ReactNode;
  voice: boolean;
  onFinished: (s: MatchState) => void;
  header?: React.ReactNode;
}) {
  // Schermo sempre acceso durante la partita (sul web può non essere supportato: si ignora).
  useEffect(() => {
    activateKeepAwakeAsync('game').catch(() => {});
    return () => { void Promise.resolve(deactivateKeepAwake('game')).catch(() => {}); };
  }, []);
  const { t } = useTranslation();
  const s = ctl.state;
  const [, setFrame] = useState(0);
  const [typed, setTyped] = useState('');
  const [wrongFlash, setWrongFlash] = useState(false);
  const [heard, setHeard] = useState('');
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('off');
  const [voiceError, setVoiceError] = useState('');
  const shake = useRef(new Animated.Value(0)).current;
  const voiceRef = useRef<VoiceSession | null>(null);
  const ctlRef = useRef(ctl);
  ctlRef.current = ctl;

  const myTurn = ctl.local.includes(s.active);
  const playing = s.phase === 'playing' && !!s.word;
  const word = s.word?.quiz.word ?? '';
  const len = normalizeWord(word).length;

  // Ridisegno continuo per orologi e lettere.
  useEffect(() => {
    const id = setInterval(() => setFrame((f) => f + 1), 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (s.phase === 'over') onFinished(s);
  }, [s.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Nuova parola: svuota l'input.
  useEffect(() => {
    setTyped('');
    setHeard('');
  }, [s.word?.deckIndex]);

  const flashWrong = useCallback(() => {
    setWrongFlash(true);
    Animated.sequence([10, -10, 6, -6, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 45, useNativeDriver: true }))).start();
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setTimeout(() => {
      setWrongFlash(false);
      setTyped('');
    }, 350);
  }, [shake]);

  const trySubmit = useCallback((text: string) => {
    const r = ctlRef.current.submit(text);
    if (r === 'wrong') flashWrong();
    else if (r === 'correct' && Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [flashWrong]);

  const onKey = useCallback((key: string) => {
    if (!playing || !myTurn || wrongFlash) return;
    if (key === 'Backspace') setTyped((x) => x.slice(0, -1));
    else if (key === 'Enter') { if (typed) trySubmit(typed); }
    else {
      const ch = normalizeWord(key);
      if (ch.length !== 1) return;
      const next = (typed + ch).slice(0, len);
      setTyped(next);
      if (next.length === len) trySubmit(next);
    }
  }, [playing, myTurn, wrongFlash, typed, len, trySubmit]);

  // Tastiera fisica sul web (PC).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.key === 'Tab') { e.preventDefault(); ctlRef.current.pass(); return; }
      if (e.key === 'Backspace' || e.key === 'Enter' || e.key.length === 1) { e.preventDefault(); onKey(e.key); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onKey]);

  // ---- Voce ----
  useEffect(() => {
    if (!voice || !voiceSupported) return;
    let cancelled = false;
    openVoice({
      onStatus: (st, detail) => {
        setVoiceStatus(st);
        if (st === 'error') setVoiceError(detail ?? '');
      },
      onText: (texts) => {
        const c = ctlRef.current;
        const w = c.state.word?.quiz;
        if (!w || c.state.phase !== 'playing' || !c.local.includes(c.state.active)) return;
        setHeard(texts[0] ?? '');
        for (const text of texts) {
          const hit = findAnswerInTranscript(text, w.word, { accepted: w.accepted });
          if (hit) { trySubmit(hit); return; }
        }
      },
    }).then((v) => {
      if (cancelled) v.close();
      else voiceRef.current = v;
    }).catch((e) => setVoiceError(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      voiceRef.current?.close();
      voiceRef.current = null;
    };
  }, [voice, trySubmit]);

  const listenKey = playing && myTurn ? `${s.word!.deckIndex}` : '';
  useEffect(() => {
    const v = voiceRef.current;
    if (!v) return;
    if (listenKey && s.word) v.listen(hintsForQuiz(s.word.quiz));
    else v.pause();
  }, [listenKey, voiceStatus === 'ready' || voiceStatus === 'listening']); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Disegno ----
  const now = ctl.now();
  const mask = currentMask(s, now);
  const last = s.last;
  const feedbackTone = last?.result.outcome === 'solved' ? 'good' : 'muted';
  const total = s.rules.playerTimeMs;
  const countdown = s.phase === 'countdown' && s.phaseUntil ? Math.ceil((s.phaseUntil - now) / 1000) : null;
  const activeName = s.players[s.active]?.name ?? '';

  let voiceLine = '';
  if (voice) {
    if (!voiceSupported) voiceLine = t('game.voiceError', { error: 'browser' });
    else if (voiceStatus === 'loading') voiceLine = t('game.voiceLoading');
    else if (voiceError === MIC_DENIED) voiceLine = t('game.micDenied');
    else if (voiceStatus === 'error' || voiceError) voiceLine = t('game.voiceError', { error: voiceError });
    else if (heard) voiceLine = t('game.heard', { text: heard });
    else if (voiceStatus === 'listening') voiceLine = t('game.listening');
  }

  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const [pipHidden, setPipHidden] = useState(false);
  const streamOf = (i: number) => (video ? (i === video.you ? video.local : video.remote) : null);
  const hasVideo = !!video && (!!video.local || !!video.remote);
  const other = video ? 1 - video.you : 0;

  const content = (
    <View style={[styles.screen, hasVideo && wide && { maxWidth: 900 }]}>
      <View style={styles.topRow}>
        {header ?? <View />}
        <Pressable onPress={ctl.quit} hitSlop={10}><Text style={styles.muted}>{t('game.quit')}</Text></Pressable>
      </View>
      <View style={styles.clocks}>
        {s.players.map((p, i) => (
          <Clock key={p.id} name={p.name} ms={remainingMs(s, i, now)} total={total} active={i === s.active && s.phase !== 'countdown'}
            color={PLAYER_COLORS[i]!} score={playerScore(p).solved} />
        ))}
      </View>
      {s.players.length > 1 && s.phase !== 'over' && (
        <Text style={[styles.turn, { color: PLAYER_COLORS[s.active] }]}>{t('game.turnOf', { name: activeName })}</Text>
      )}

      {extra}
      <View style={[styles.center, hasVideo && styles.centerVideo]}>
        {countdown !== null ? (
          <Text style={styles.countdown}>{countdown > 0 ? countdown : t('game.ready')}</Text>
        ) : s.phase === 'feedback' && last ? (
          <View style={styles.block}>
            <Text style={[styles.outcome, { color: last.result.outcome === 'solved' ? colors.good : colors.muted }]}>
              {t(`game.${last.result.outcome}`)}
            </Text>
            <WordCells letters={[...last.result.word]} tone={feedbackTone} />
          </View>
        ) : s.word && mask ? (
          <View style={styles.block}>
            <Text style={styles.clue}>{s.word.quiz.clue}</Text>
            <Animated.View style={{ transform: [{ translateX: shake }], gap: 10 }}>
              <WordCells letters={mask} />
              <WordCells letters={Array.from({ length: len }, (_, i) => typed[i] ?? null)} tone={wrongFlash ? 'bad' : 'typed'} />
            </Animated.View>
          </View>
        ) : null}
        <Text style={styles.heard} numberOfLines={1}>{voiceLine}</Text>
      </View>

      <View style={styles.bottom}>
        {s.rules.allowPass && (
          <Pressable onPress={ctl.pass} disabled={!playing || !myTurn} style={[styles.pass, (!playing || !myTurn) && { opacity: 0.4 }]}>
            <Text style={styles.passText}>{t('game.pass')}</Text>
          </Pressable>
        )}
        <Keyboard onKey={onKey} disabled={!playing || !myTurn} />
      </View>
    </View>
  );

  if (!hasVideo || !video) return content;
  // Con il video: su schermi larghi i due giocatori affiancati (come in TV), su quelli stretti
  // chi sta giocando a tutto schermo e l'altro in un riquadro piccolo che si può nascondere.
  return (
    <View style={{ flex: 1 }}>
      {wide ? (
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
          {[0, 1].map((i) => (
            <VideoView key={i} stream={streamOf(i)} mirror={i === video.you} muted={i === video.you}
              style={{ flex: 1, borderWidth: 3, borderColor: i === s.active && s.phase !== 'over' ? PLAYER_COLORS[i] : 'transparent' }} />
          ))}
        </View>
      ) : (
        <>
          <VideoView stream={streamOf(s.active)} mirror={s.active === video.you} muted={s.active === video.you} style={StyleSheet.absoluteFill} />
          {!pipHidden && (
            <Pressable onPress={() => setPipHidden(true)} style={styles.pip}>
              <VideoView stream={streamOf(s.active === video.you ? other : video.you)} mirror={s.active !== video.you}
                muted={s.active !== video.you} style={{ flex: 1 }} />
            </Pressable>
          )}
          {pipHidden && (
            <Pressable onPress={() => setPipHidden(false)} style={styles.pipShow}><Text style={styles.muted}>▣</Text></Pressable>
          )}
        </>
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(10,12,16,0.25)' }]} pointerEvents="none" />
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 16, gap: 12 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  clocks: { flexDirection: 'row', gap: 10 },
  turn: { textAlign: 'center', fontSize: 16, fontWeight: '600' },
  center: { flex: 1, justifyContent: 'center', gap: 16 },
  centerVideo: { justifyContent: 'flex-end', backgroundColor: 'transparent' },
  pip: { position: 'absolute', top: 230, right: 12, width: 96, height: 128, borderRadius: 10, overflow: 'hidden', borderWidth: 2, borderColor: '#fff', zIndex: 5 },
  pipShow: { position: 'absolute', top: 230, right: 12, padding: 8, borderRadius: 8, backgroundColor: 'rgba(20,22,28,0.8)', zIndex: 5 },
  block: { gap: 20, alignItems: 'center', backgroundColor: 'rgba(14,16,22,0.78)', borderRadius: 16, padding: 14 },
  clue: { color: colors.text, fontSize: 24, textAlign: 'center', lineHeight: 32 },
  countdown: { color: colors.accent, fontSize: 64, fontWeight: '700', textAlign: 'center' },
  outcome: { fontSize: 22, fontWeight: '700' },
  heard: { color: colors.muted, textAlign: 'center', minHeight: 20 },
  bottom: { gap: 10 },
  pass: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 28, borderRadius: 20, borderWidth: 1, borderColor: colors.border },
  passText: { color: colors.text, fontSize: 16 },
  muted: { color: colors.muted, fontSize: 15 },
});
