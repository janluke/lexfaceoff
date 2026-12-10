import './style.css';
import {
  DEFAULT_RULES, findAnswerInTranscript, findCandidates, isCorrect, maskWord, normalizeWord,
  planReveal, visiblePositions, type LexiconEntry, type RevealPlan,
} from '@lexfaceoff/game-core';
import quizzes from '@lexfaceoff/lab-data/sample-quizzes.json';
import lexiconUrl from '@lexfaceoff/lab-data/lexicon-it.json?url';
import { openMic, type MicSession } from './audio';
import type { RecognitionRound, VoiceEngine } from './engine';
import { loadVoskEngine } from './vosk-engine';
import { summarize, toCsv, type Attempt, type Mode, type Outcome } from '@lexfaceoff/lab-data';

const BASE = import.meta.env.BASE_URL;
const STORAGE_KEY = 'lexfaceoff.voicelab.attempts';
/** Dopo l'ultima lettera rivelabile, quanto aspettare prima di dare la parola per mancata. */
const GRACE_MS = 10_000;
const MAX_CANDIDATES = 800;

interface Quiz { clue: string; word: string }

const app = document.querySelector<HTMLDivElement>('#app')!;
let lexicon: LexiconEntry[] = [];
let engine: VoiceEngine | null = null;
let mic: MicSession | null = null;
let mode: Mode = 'ristretto';
let attempts: Attempt[] = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
let order: number[] = shuffle([...quizzes.keys()]);
// ?parola=xxx mette in testa quel quiz (utile per prove ripetibili)
const forced = new URLSearchParams(location.search).get('parola');
if (forced) {
  const i = quizzes.findIndex((q) => q.word === forced);
  if (i >= 0) order = [i, ...order.filter((x) => x !== i)];
}
let cursor = 0;

// Stato del round in corso
let round: {
  quiz: Quiz; plan: RevealPlan; t0: number; rec: RecognitionRound; candidates: number;
  heard: string; heardAll: string[]; speechStart: number | null; lastVoice: number | null;
  voiced: boolean; timer: number; done: boolean;
} | null = null;
let noiseFloor = 0.005;

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
const deviceLabel = () => {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'altro';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'altro';
  return `${os} ${br}`;
};
const fmt = (v: number | null, unit = ' ms') => (v === null ? '–' : `${Math.round(v)}${unit}`);
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));

// ---------- Schermata iniziale ----------

function renderHome(status = '') {
  const s1 = summarize(attempts, 'ristretto');
  const s2 = summarize(attempts, 'libero');
  const row = (label: string, s: ReturnType<typeof summarize>) => `
    <tr><td>${label}</td><td>${s.recognized}/${s.tried}</td><td>${s.rate === null ? '–' : Math.round(s.rate * 100) + '%'}</td>
    <td>${fmt(s.p50)}</td><td>${fmt(s.p90)}</td></tr>`;
  app.innerHTML = `
    <main class="home">
      <h1>LexFaceOff <span>laboratorio voce</span></h1>
      <p class="muted">Leggi la definizione e pronuncia la risposta. Ogni ${DEFAULT_RULES.revealIntervalMs / 1000} s compare una lettera.
      Misuriamo quante parole il riconoscitore prende e con quanto ritardo dalla fine della tua voce.</p>
      <fieldset class="modes">
        <label><input type="radio" name="mode" value="ristretto" ${mode === 'ristretto' ? 'checked' : ''}/> Vocabolario ristretto ai candidati</label>
        <label><input type="radio" name="mode" value="libero" ${mode === 'libero' ? 'checked' : ''}/> Trascrizione libera</label>
      </fieldset>
      <button id="start" class="primary" ${engine ? '' : 'disabled'}>${engine ? 'Inizia' : 'Caricamento…'}</button>
      <p class="status">${status}</p>
      <h2>Risultati su questo dispositivo (${deviceLabel()})</h2>
      <table class="summary">
        <tr><th>Modalità</th><th>Prese</th><th>%</th><th>Ritardo p50</th><th>Ritardo p90</th></tr>
        ${row('Ristretto', s1)}${row('Libero', s2)}
      </table>
      <div class="actions">
        <button id="csv" ${attempts.length ? '' : 'disabled'}>Scarica CSV</button>
        <button id="reset" ${attempts.length ? '' : 'disabled'}>Azzera risultati</button>
      </div>
      <details><summary>Ultimi tentativi</summary>
        <table class="log"><tr><th>Parola</th><th>Modalità</th><th>Esito</th><th>Capito</th><th>Ritardo</th></tr>
        ${attempts.slice(-30).reverse().map((a) => `<tr class="${a.outcome}"><td>${a.word}</td><td>${a.mode}</td><td>${a.outcome}</td><td>${a.heard}</td><td>${fmt(a.msAfterSpeech)}</td></tr>`).join('')}
        </table>
      </details>
    </main>`;
  app.querySelectorAll<HTMLInputElement>('input[name=mode]').forEach((el) => el.addEventListener('change', () => (mode = el.value as Mode)));
  app.querySelector('#start')!.addEventListener('click', start);
  app.querySelector('#csv')!.addEventListener('click', downloadCsv);
  app.querySelector('#reset')!.addEventListener('click', () => {
    if (window.confirm('Cancellare tutti i risultati salvati su questo dispositivo?')) { attempts = []; save(); renderHome(); }
  });
}

function downloadCsv() {
  const blob = new Blob([toCsv(attempts, deviceLabel())], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lexfaceoff-voce-${deviceLabel().replace(' ', '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

// ---------- Round ----------

async function start() {
  try {
    if (!mic) {
      mic = await openMic();
      mic.onChunk = onAudio;
    }
  } catch (e) {
    renderHome(`Microfono non disponibile: ${(e as Error).message}`);
    return;
  }
  nextRound();
}

function nextRound() {
  const quiz = quizzes[order[cursor % order.length]!]!;
  cursor++;
  const plan = planReveal(quiz.word.length);
  const mask = maskWord(quiz.word, new Set([0]));
  const vocab = mode === 'ristretto'
    ? findCandidates(lexicon, normalizeWord(quiz.word).length, mask, MAX_CANDIDATES).map((e) => e.word)
    : undefined;
  const rec = engine!.startRound(mic!.sampleRate, vocab);
  round = {
    quiz, plan, t0: performance.now(), rec, candidates: vocab?.length ?? 0,
    heard: '', heardAll: [], speechStart: null, lastVoice: null, voiced: false, timer: 0, done: false,
  };
  rec.onHypothesis((h) => {
    if (!round || round.done) return;
    round.heard = h.text;
    if (h.final) round.heardAll.push(h.text);
    if (findAnswerInTranscript(h.text, quiz.word)) finish('riconosciuta');
    else renderHeard();
  });
  renderRound();
  round.timer = window.setInterval(tick, 100);
}

function onAudio(chunk: Float32Array, rms: number) {
  const now = performance.now();
  // Stima semplice del parlato: soglia sopra il rumore di fondo.
  const threshold = Math.max(0.012, noiseFloor * 3);
  const voiced = rms > threshold;
  if (!voiced) noiseFloor = noiseFloor * 0.98 + rms * 0.02;
  if (round && !round.done) {
    if (voiced) {
      if (!round.voiced && (round.lastVoice === null || now - round.lastVoice > 500)) round.speechStart = now;
      round.lastVoice = now;
    }
    round.voiced = voiced;
    round.rec.feed(chunk, mic!.sampleRate);
    const meter = app.querySelector<HTMLDivElement>('.meter > div');
    if (meter) meter.style.width = `${Math.min(100, (rms / 0.15) * 100)}%`;
  }
}

function tick() {
  if (!round) return;
  const elapsed = performance.now() - round.t0;
  renderCells(elapsed);
  const allShownAt = round.plan.order.length * DEFAULT_RULES.revealIntervalMs;
  if (elapsed > allShownAt + GRACE_MS) finish('mancata');
}

function finish(outcome: Outcome) {
  if (!round || round.done) return;
  const r = round;
  r.done = true;
  window.clearInterval(r.timer);
  r.rec.stop();
  const now = performance.now();
  const recognized = outcome === 'riconosciuta';
  const elapsed = now - r.t0;
  attempts.push({
    engine: engine!.name, mode, word: r.quiz.word, outcome, heard: r.heard, heardAll: r.heardAll,
    candidates: r.candidates,
    revealedLetters: visiblePositions(r.plan, elapsed, DEFAULT_RULES.revealIntervalMs).size,
    msToMatch: recognized ? elapsed : null,
    msAfterSpeech: recognized && r.lastVoice !== null ? (r.voiced ? 0 : Math.max(0, now - r.lastVoice)) : null,
    msFromSpeechStart: recognized && r.speechStart !== null ? now - r.speechStart : null,
  });
  save();
  renderOutcome(outcome);
  round = null;
}

// ---------- Rendering del round ----------

function renderRound() {
  const r = round!;
  app.innerHTML = `
    <main class="round">
      <header><span class="tag">${mode === 'ristretto' ? `Ristretto · ${r.candidates} candidati` : 'Libero'}</span>
        <button id="stop" class="link">Termina</button></header>
      <p class="clue">${escapeHtml(r.quiz.clue)}</p>
      <div class="cells"></div>
      <div class="meter"><div></div></div>
      <p class="heard">Parla pure…</p>
      <form id="type"><input id="answer" autocomplete="off" autocapitalize="off" placeholder="Oppure scrivi la risposta" /><button>Invia</button></form>
      <div class="actions">
        <button id="miss" title="L'hai detta giusta ma non è stata presa">Detta giusta, non presa</button>
        <button id="skip" title="Non conosci la risposta">Non la so</button>
      </div>
      <div class="outcome" hidden></div>
    </main>`;
  renderCells(0);
  app.querySelector('#stop')!.addEventListener('click', () => {
    if (round) { window.clearInterval(round.timer); round.rec.stop(); round = null; }
    renderHome();
  });
  app.querySelector('#miss')!.addEventListener('click', () => finish('mancata'));
  app.querySelector('#skip')!.addEventListener('click', () => finish('saltata'));
  app.querySelector('#type')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = app.querySelector<HTMLInputElement>('#answer')!;
    if (round && isCorrect(input.value, round.quiz.word)) finish('digitata');
    else { input.classList.add('wrong'); setTimeout(() => input.classList.remove('wrong'), 400); }
  });
}

function renderCells(elapsed: number) {
  const r = round;
  const el = app.querySelector('.cells');
  if (!r || !el) return;
  const mask = maskWord(r.quiz.word, visiblePositions(r.plan, elapsed, DEFAULT_RULES.revealIntervalMs));
  const html = mask.map((c) => `<span class="cell">${c ?? ''}</span>`).join('');
  if (el.innerHTML !== html) el.innerHTML = html;
}

function renderHeard() {
  const el = app.querySelector('.heard');
  if (el && round) el.textContent = `Ho capito: ${round.heard}`;
}

function renderOutcome(outcome: Outcome) {
  const el = app.querySelector<HTMLDivElement>('.outcome');
  const word = attempts.at(-1)!.word;
  const last = attempts.at(-1)!;
  if (el) {
    el.hidden = false;
    el.className = `outcome ${outcome}`;
    el.innerHTML = outcome === 'riconosciuta'
      ? `✓ ${word} <small>${fmt(last.msAfterSpeech)} dopo la fine della voce</small>`
      : outcome === 'digitata' ? `✓ ${word} <small>scritta</small>` : `${word}`;
    app.querySelector('.cells')!.innerHTML = [...word].map((c) => `<span class="cell shown">${c}</span>`).join('');
  }
  setTimeout(nextRound, outcome === 'riconosciuta' || outcome === 'digitata' ? 1200 : 2200);
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

// ---------- Avvio ----------

renderHome('Scarico il lessico e il modello vocale (circa 50 MB la prima volta)…');
(async () => {
  try {
    const raw: [string, number][] = await (await fetch(lexiconUrl)).json();
    lexicon = raw.map(([word, freq]) => ({ word, freq }));
    const t = performance.now();
    engine = await loadVoskEngine(`${BASE}models/vosk-small-it.tar.gz`);
    renderHome(`Pronto. Modello caricato in ${((performance.now() - t) / 1000).toFixed(1)} s.`);
  } catch (e) {
    renderHome(`Errore nel caricamento: ${(e as Error)?.message ?? e}`);
  }
})();
