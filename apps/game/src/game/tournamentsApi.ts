import type { StandingRow, Tournament, TournamentFormat } from '@lexfaceoff/game-core';
import { call } from './api';

/** Client for online tournaments between friends (see apps/server/src/tournaments.ts). */

export type OnlineTournamentStatus = 'open' | 'running' | 'finished' | 'cancelled';
/** Knockout: time to play each round's match. */
export const MATCH_HOURS = [12, 24, 48, 72] as const;
/** Round robin: how long the whole tournament lasts (one deadline for every match). */
export const DURATION_DAYS = [3, 7, 14, 30] as const;

export interface OnlineTournamentSummary {
  id: string;
  name: string;
  format: TournamentFormat;
  status: OnlineTournamentStatus;
  /** Knockout only. */
  matchHours: number | null;
  /** Round robin only. */
  durationDays: number | null;
  /** Round robin: the deadline of every match, set when the tournament starts. */
  endsAt: string | null;
  organizer: { name: string; me: boolean };
  players: number;
  pending: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  early: boolean;
  toPlay: number;
  myDeadline: string | null;
  myRank: number | null;
  winnerName: string | null;
}

export interface OnlineTournamentList {
  invites: OnlineTournamentSummary[];
  current: OnlineTournamentSummary[];
  past: OnlineTournamentSummary[];
}

export interface OnlineTournamentMatch {
  id: string;
  round: number;
  a: string;
  b: string;
  deadline: string;
  decided: boolean;
  played: { a: boolean; b: boolean };
  /** Decided by a live duel. */
  live: boolean;
  /** A live room is open for this match (differita is paused meanwhile). */
  liveOpen: boolean;
}

export interface OnlineTournamentDetail {
  id: string;
  name: string;
  format: TournamentFormat;
  /** Knockout only. */
  matchHours: number | null;
  /** Round robin only. */
  durationDays: number | null;
  /** Round robin: the deadline of every match, set when the tournament starts. */
  endsAt: string | null;
  status: OnlineTournamentStatus;
  /** You organize it and no match has been played yet: the format can still change. */
  formatEditable: boolean;
  organizer: { id: string; name: string; me: boolean };
  myStatus: 'invited' | 'joined' | 'declined';
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  players: { id: string; name: string; status: 'invited' | 'joined' | 'declined'; me: boolean }[];
  tournament: Tournament | null;
  standings: StandingRow[] | null;
  winner: string | null;
  matches: OnlineTournamentMatch[];
}

export interface MatchToPlay {
  tournamentId: string;
  matchId: string;
  seed: number;
  quizIds: string[];
  deadline: string;
  opponent: { id: string; name: string } | null;
}

export const listTournaments = () => call<OnlineTournamentList>('/api/tournaments');
export const getTournament = (id: string) => call<OnlineTournamentDetail>(`/api/tournaments/${id}`);
export const organizeTournament = (body: { name: string; format: TournamentFormat; matchHours?: number; durationDays?: number; invite: string[] }) =>
  call<{ id: string }>('/api/tournaments', { method: 'POST', body });
export const joinTournament = (id: string) => call(`/api/tournaments/${id}/join`, { method: 'POST', body: {} });
export const declineTournament = (id: string) => call(`/api/tournaments/${id}/decline`, { method: 'POST', body: {} });
export const startTournament = (id: string) => call(`/api/tournaments/${id}/start`, { method: 'POST', body: {} });
/** Organizer only: the name at any time, the format (with its timing) while no match has been played. */
export const editTournament = (id: string, body: { name: string; format?: TournamentFormat; matchHours?: number; durationDays?: number }) =>
  call(`/api/tournaments/${id}/edit`, { method: 'POST', body });
export const cancelTournament = (id: string) => call(`/api/tournaments/${id}/cancel`, { method: 'POST', body: {} });
export const getMatchToPlay = (id: string, matchId: string) => call<MatchToPlay>(`/api/tournaments/${id}/matches/${matchId}`);
export const submitMatchEntry = (id: string, matchId: string, words: unknown[]) =>
  call<{ solved: number; tiebreakMs: number }>(`/api/tournaments/${id}/matches/${matchId}/entry`, { method: 'POST', body: { words } });
export const startLiveMatch = (id: string, matchId: string) =>
  call<{ code: string; opponent: { id: string; name: string }; created: boolean; inviteId?: number }>(
    `/api/tournaments/${id}/matches/${matchId}/live`, { method: 'POST', body: {} });
