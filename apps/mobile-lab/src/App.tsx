import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, SafeAreaView, ScrollView, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import {
  DEFAULT_RULES, findAnswerInTranscript, findCandidates, isCorrect, maskWord, normalizeWord,
  planReveal, visiblePositions, type LexiconEntry, type RevealPlan,
} from '@lexfaceoff/game-core';
import { summarize, toCsv, type Attempt, type Mode, type Outcome, type SampleQuiz } from '@lexfaceoff/lab-data';
import rawLexicon from '@lexfaceoff/lab-data/lexicon-it.json';
import quizzes from '@lexfaceoff/lab-data/sample-quizzes.json';

const LANG = 'it-IT';
const GRACE_MS = 10_000;
/** Quante parole suggerire al riconoscitore di sistema (limite prudente, da tarare). */
const MAX_HINTS = 150;
/** Sopra questo volume (scala -2..10 della libreria) consideriamo che stai parlando. */
const VOICE_LEVEL = 1;

const lexicon: LexiconEntry[] = (rawLexicon as [string, number][]).map(([word, freq]) => ({ word, freq }));
const allQuizzes = quizzes as SampleQuiz[];

interface Round {
  quiz: SampleQuiz; plan: RevealPlan; t0: number; hints: number;
  heard: string; heardAll: string[]; speechStart: number | null; lastVoice: number | null; voiced: boolean; done: boolean;
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
const fmt = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`);

export default function App() {
  const [mode, setMode] = useState<Mode>('ristretto');
  const [onDevice, setOnDevice] = useState(true);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [status, setStatus] = useState('');
  const [, setFrame] = useState(0); // forza il ridisegno durante il round
  const [outcome, setOutcome] = useState<{ word: string; outcome: Outcome; delay: number | null } | null>(null);
  const [typed, setTyped] = useState('');
  const round = useRef<Round | null>(null);
  const order = useRef<number[]>(shuffle([...allQuizzes.keys()]));
  const cursor = useRef(0);
  const listening = useRef(false);
  const settings = useRef({ mode, onDevice });
  settings.current = { mode, onDevice };

  const engineName = `android-sistema${onDevice ? '-ondevice' : ''}`;

  const startListening = useCallback((r: Round) => {
    const { mode: m, onDevice: od } = settings.current;
    const hints = m === 'ristretto'
      ? findCandidates(lexicon, normalizeWord(r.quiz.word).length, maskWord(r.quiz.word, new Set([0])), MAX_HINTS).map((e) => e.word)
      : undefined;
    r.hints = hints?.length ?? 0;
    listening.current = true;
    ExpoSpeechRecognitionModule.start({
      lang: LANG,
      interimResults: true,
      continuous: true,
      maxAlternatives: 5,
      contextualStrings: hints,
      requiresOnDeviceRecognition: od,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 50 },
    });
  }, []);

  const finish = useCallback((o: Outcome) => {
    const r = round.current;
    if (!r || r.done) return;
    r.done = true;
    listening.current = false;
    ExpoSpeechRecognitionModule.abort();
    const now = Date.now();
    const elapsed = now - r.t0;
    const ok = o === 'riconosciuta';
    const delay = ok && r.lastVoice !== null ? (r.voiced ? 0 : Math.max(0, now - r.lastVoice)) : null;
    const attempt: Attempt = {
      engine: engineName, mode: settings.current.mode, word: r.quiz.word, outcome: o, heard: r.heard, heardAll: r.heardAll,
      candidates: r.hints, revealedLetters: visiblePositions(r.plan, elapsed, DEFAULT_RULES.revealIntervalMs).size,
      msToMatch: ok ? elapsed : null, msAfterSpeech: delay, msFromSpeechStart: ok && r.speechStart !== null ? now - r.speechStart : null,
    };
    setAttempts((a) => [...a, attempt]);
    setOutcome({ word: r.quiz.word, outcome: o, delay });
    setTimeout(() => nextRound(), ok || o === 'digitata' ? 1200 : 2200);
  }, [engineName]);

  const nextRound = useCallback(() => {
    if (!round.current) return; // sessione terminata
    const quiz = allQuizzes[order.current[cursor.current % order.current.length]!]!;
    cursor.current++;
    const r: Round = {
      quiz, plan: planReveal(quiz.word.length), t0: Date.now(), hints: 0,
      heard: '', heardAll: [], speechStart: null, lastVoice: null, voiced: false, done: false,
    };
    round.current = r;
    setOutcome(null);
    setTyped('');
    startListening(r);
  }, [startListening]);

  const startSession = useCallback(async () => {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setStatus('Permesso del microfono negato.'); return; }
    if (onDevice && !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      setStatus('Riconoscimento sul dispositivo non supportato qui: disattiva "Solo sul dispositivo".');
      return;
    }
    round.current = { done: true } as Round; // segnaposto: la sessione è attiva
    nextRound();
  }, [nextRound, onDevice]);

  const stopSession = useCallback(() => {
    listening.current = false;
    ExpoSpeechRecognitionModule.abort();
    round.current = null;
    setOutcome(null);
    setFrame((f) => f + 1);
  }, []);

  const downloadItalian = useCallback(async () => {
    const res = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale: LANG });
    setStatus(`Download modello italiano: ${res.status}`);
  }, []);

  // ---- Eventi del riconoscitore ----
  useSpeechRecognitionEvent('result', (e) => {
    const r = round.current;
    if (!r || r.done) return;
    const texts = e.results.map((x) => x.transcript);
    r.heard = texts[0] ?? '';
    if (e.isFinal && r.heard) r.heardAll.push(r.heard);
    if (texts.some((t) => findAnswerInTranscript(t, r.quiz.word))) finish('riconosciuta');
    else setFrame((f) => f + 1);
  });
  useSpeechRecognitionEvent('volumechange', (e) => {
    const r = round.current;
    if (!r || r.done) return;
    const now = Date.now();
    const voiced = e.value > VOICE_LEVEL;
    if (voiced) {
      if (!r.voiced && (r.lastVoice === null || now - r.lastVoice > 500)) r.speechStart = now;
      r.lastVoice = now;
    }
    r.voiced = voiced;
  });
  useSpeechRecognitionEvent('end', () => {
    // Su alcuni dispositivi la sessione si chiude da sola: la riapriamo finché il round è in corso.
    const r = round.current;
    if (listening.current && r && !r.done) startListening(r);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error !== 'aborted' && e.error !== 'no-speech') setStatus(`Errore: ${e.error} ${e.message}`);
  });

  // ---- Timer delle lettere ----
  useEffect(() => {
    const id = setInterval(() => {
      const r = round.current;
      if (!r || r.done || !r.plan) return;
      const elapsed = Date.now() - r.t0;
      if (elapsed > r.plan.order.length * DEFAULT_RULES.revealIntervalMs + GRACE_MS) finish('mancata');
      setFrame((f) => f + 1);
    }, 100);
    return () => clearInterval(id);
  }, [finish]);

  const share = useCallback(() => {
    Share.share({ message: toCsv(attempts, 'Android app'), title: 'lexfaceoff-voce.csv' });
  }, [attempts]);

  const s1 = useMemo(() => summarize(attempts, 'ristretto'), [attempts]);
  const s2 = useMemo(() => summarize(attempts, 'libero'), [attempts]);
  const r = round.current;
  const inRound = !!r && !!r.plan;

  if (inRound && r) {
    const elapsed = Date.now() - r.t0;
    const cells = outcome ? [...r.quiz.word] : maskWord(r.quiz.word, visiblePositions(r.plan, elapsed, DEFAULT_RULES.revealIntervalMs));
    return (
      <SafeAreaView style={styles.screen}>
        <StatusBar style="light" />
        <View style={styles.row}>
          <Text style={styles.muted}>{mode === 'ristretto' ? `Ristretto · ${r.hints} suggerimenti` : 'Libero'}</Text>
          <Pressable onPress={stopSession}><Text style={styles.muted}>Termina</Text></Pressable>
        </View>
        <Text style={styles.clue}>{r.quiz.clue}</Text>
        <View style={styles.cells}>
          {cells.map((c, i) => <View key={i} style={[styles.cell, outcome && styles.cellShown]}><Text style={styles.cellText}>{(c ?? '').toUpperCase()}</Text></View>)}
        </View>
        <Text style={styles.heard}>{r.heard ? `Ho capito: ${r.heard}` : 'Parla pure…'}</Text>
        <View style={styles.row}>
          <TextInput style={styles.input} value={typed} onChangeText={setTyped} placeholder="Oppure scrivi la risposta" placeholderTextColor="#777"
            autoCapitalize="none" autoCorrect={false} onSubmitEditing={() => isCorrect(typed, r.quiz.word) && finish('digitata')} />
        </View>
        <View style={styles.row}>
          <Btn label="Detta giusta, non presa" onPress={() => finish('mancata')} />
          <Btn label="Non la so" onPress={() => finish('saltata')} />
        </View>
        {outcome && (
          <Text style={[styles.outcome, { color: outcome.outcome === 'riconosciuta' || outcome.outcome === 'digitata' ? '#4cc38a' : '#e5484d' }]}>
            {outcome.word}{outcome.outcome === 'riconosciuta' ? `  ·  ${fmt(outcome.delay)}` : ''}
          </Text>
        )}
        {!!status && <Text style={styles.muted}>{status}</Text>}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ gap: 16 }}>
        <Text style={styles.title}>LexFaceOff <Text style={styles.accent}>lab voce</Text></Text>
        <Text style={styles.muted}>Riconoscimento vocale del sistema. Pronuncia la risposta: ogni 2 s compare una lettera.</Text>
        <View style={styles.row}>
          <Btn label="Ristretto" active={mode === 'ristretto'} onPress={() => setMode('ristretto')} />
          <Btn label="Libero" active={mode === 'libero'} onPress={() => setMode('libero')} />
        </View>
        <View style={styles.row}>
          <Text style={styles.text}>Solo sul dispositivo (offline)</Text>
          <Switch value={onDevice} onValueChange={setOnDevice} />
        </View>
        <Btn label="Inizia" primary onPress={startSession} />
        <Btn label="Scarica il modello italiano offline" onPress={downloadItalian} />
        {!!status && <Text style={styles.muted}>{status}</Text>}
        <Text style={styles.h2}>Risultati</Text>
        {[['Ristretto', s1] as const, ['Libero', s2] as const].map(([label, s]) => (
          <Text key={label} style={styles.text}>
            {label}: {s.recognized}/{s.tried} {s.rate === null ? '' : `(${Math.round(s.rate * 100)}%)`} · p50 {fmt(s.p50)} · p90 {fmt(s.p90)}
          </Text>
        ))}
        <Btn label="Condividi CSV" onPress={share} disabled={!attempts.length} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Btn(p: { label: string; onPress: () => void; primary?: boolean; active?: boolean; disabled?: boolean }) {
  return (
    <Pressable onPress={p.onPress} disabled={p.disabled}
      style={[styles.btn, p.primary && styles.btnPrimary, p.active && styles.btnActive, p.disabled && { opacity: 0.5 }]}>
      <Text style={[styles.text, p.primary && { color: '#111', fontWeight: '700' }]}>{p.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#14161c', padding: 16, paddingTop: 48, gap: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { color: '#eceef3', fontSize: 28, fontWeight: '700' },
  accent: { color: '#f5b83d', fontWeight: '400', fontSize: 18 },
  h2: { color: '#eceef3', fontSize: 18, fontWeight: '600', marginTop: 16 },
  text: { color: '#eceef3', fontSize: 16 },
  muted: { color: '#9aa0ad', fontSize: 14 },
  clue: { color: '#eceef3', fontSize: 24, marginVertical: 24 },
  cells: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  cell: { width: 36, height: 46, borderRadius: 8, backgroundColor: '#232733', alignItems: 'center', justifyContent: 'center' },
  cellShown: { backgroundColor: '#2c3a30' },
  cellText: { color: '#eceef3', fontSize: 24, fontWeight: '700' },
  heard: { color: '#9aa0ad', textAlign: 'center', minHeight: 22 },
  input: { flex: 1, borderWidth: 1, borderColor: '#3a3f4d', borderRadius: 10, padding: 10, color: '#eceef3', backgroundColor: '#1d2029' },
  btn: { borderWidth: 1, borderColor: '#3a3f4d', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: '#1d2029' },
  btnPrimary: { backgroundColor: '#f5b83d', borderColor: '#f5b83d', alignItems: 'center' },
  btnActive: { borderColor: '#f5b83d' },
  outcome: { fontSize: 22, textAlign: 'center' },
});
