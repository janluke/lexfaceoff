import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Curve, Score } from '@lexfaceoff/game-core';

export interface Settings {
  voice: boolean;
  /** Browser only: on-device speech recognizer (downloaded in the settings) instead of the cloud one. */
  offlineVoice: boolean;
  /** Sound effects (buttons, match, notifications). */
  sound: boolean;
  curve: Curve;
  names: [string, string];
  /** Level range required for a random opponent in differita (± points); null = automatic. */
  asyncRange: number | null;
}

const KEYS = { settings: 'lfo.settings', best: 'lfo.best', seen: 'lfo.seen' };
const DEFAULT_SETTINGS: Settings = { voice: false, offlineVoice: false, sound: true, curve: 'progressiva', names: ['', ''], asyncRange: null };
/** Quante parole già viste ricordare, per non riproporle subito. */
const SEEN_LIMIT = 600;

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const v = await AsyncStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

export const loadSettings = () => read(KEYS.settings, DEFAULT_SETTINGS);
export const saveSettings = (s: Settings) => AsyncStorage.setItem(KEYS.settings, JSON.stringify(s));

export type Bests = Partial<Record<Curve, Score>>;
export const loadBests = () => read<Bests>(KEYS.best, {});
export const saveBests = (b: Bests) => AsyncStorage.setItem(KEYS.best, JSON.stringify(b));

export async function loadSeen(): Promise<string[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEYS.seen)) ?? '[]');
  } catch {
    return [];
  }
}
export async function addSeen(ids: string[]) {
  const seen = await loadSeen();
  const next = [...seen.filter((x) => !ids.includes(x)), ...ids].slice(-SEEN_LIMIT);
  await AsyncStorage.setItem(KEYS.seen, JSON.stringify(next));
}

/** "Non mostrare di nuovo" on the explanation of the duel's extra word. */
export async function loadHideExtraWordRule(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem('lfo.hideExtraWordRule')) === '1';
  } catch {
    return false;
  }
}
export const saveHideExtraWordRule = (hide: boolean) => AsyncStorage.setItem('lfo.hideExtraWordRule', hide ? '1' : '0');

/** Id anonimo e stabile di questo dispositivo, per rientrare nelle stanze online. */
export async function devicePlayerId(): Promise<string> {
  let id = await AsyncStorage.getItem('lfo.pid');
  if (!id) {
    id = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
    await AsyncStorage.setItem('lfo.pid', id);
  }
  return id;
}
