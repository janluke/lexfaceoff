/**
 * Tournaments played on this device, saved after every match so they can be resumed
 * later (also after closing the app) or ended early with "Concludi ora".
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createTournament, drawSeeds, endEarly, recordResult, type Tournament, type TournamentFormat, type TournamentMatchResult,
} from '@lexfaceoff/game-core';

const KEY = 'lfo.tournaments';
/** Finished tournaments kept on this device ("Tornei conclusi"), the most recent first. */
const KEEP_FINISHED = 30;

export interface LocalTournament {
  id: string;
  createdAt: string;
  updatedAt: string;
  t: Tournament;
}

async function readAll(): Promise<LocalTournament[]> {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeAll(list: LocalTournament[]) {
  const open = list.filter((x) => !x.t.ended);
  const done = list.filter((x) => x.t.ended).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, KEEP_FINISHED);
  await AsyncStorage.setItem(KEY, JSON.stringify([...open, ...done]));
}

/** All tournaments on this device (in progress and finished), the most recently played first. */
export async function loadLocalTournaments(): Promise<LocalTournament[]> {
  return (await readAll()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function loadLocalTournament(id: string): Promise<LocalTournament | null> {
  return (await readAll()).find((x) => x.id === id) ?? null;
}

async function save(entry: LocalTournament): Promise<LocalTournament> {
  const next = { ...entry, updatedAt: new Date().toISOString() };
  const list = await readAll();
  await writeAll([...list.filter((x) => x.id !== entry.id), next]);
  return next;
}

/** Starts a tournament: the seeds (and so the knockout byes) are drawn at random. */
export async function startLocalTournament(format: TournamentFormat, names: string[]): Promise<LocalTournament> {
  const entrants = drawSeeds(names.map((name, i) => ({ id: `p${i + 1}`, name: name.trim() })));
  const now = new Date().toISOString();
  const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  return save({ id, createdAt: now, updatedAt: now, t: createTournament(format, entrants) });
}

export async function saveLocalResult(entry: LocalTournament, matchId: string, result: TournamentMatchResult) {
  return save({ ...entry, t: recordResult(entry.t, matchId, result) });
}

export async function endLocalTournament(entry: LocalTournament) {
  return save({ ...entry, t: endEarly(entry.t) });
}

export async function deleteLocalTournament(id: string) {
  await writeAll((await readAll()).filter((x) => x.id !== id));
}
