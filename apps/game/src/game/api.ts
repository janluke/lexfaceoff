import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Curve, EntryWord, NotificationsResponse, Score } from '@lexfaceoff/game-core';
import { serverUrl } from './online';

/** Client minimo per account (Better Auth, token bearer) e sfide asincrone. */
const TOKEN_KEY = 'lfo.token';
let token: string | null = null;
let loaded = false;

export interface Me { id: string; name: string; email: string; isAnonymous: boolean }

export async function getToken() {
  if (!loaded) { token = await AsyncStorage.getItem(TOKEN_KEY); loaded = true; }
  return token;
}
async function setToken(t: string | null) {
  token = t;
  loaded = true;
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const base = serverUrl();
  if (!base) throw new ApiError(0, 'no-server');
  const t = await getToken();
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const newToken = res.headers.get('set-auth-token');
  if (newToken) await setToken(newToken);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? data.error ?? data.message ?? `HTTP ${res.status}`);
  return data as T;
}

export async function getMe(): Promise<Me | null> {
  if (!(await getToken())) return null;
  const s = await call<{ user: Me } | null>('/api/auth/get-session').catch(() => null);
  return s?.user ?? null;
}

/** Sessione garantita: se non c'è, entra come ospite. */
export async function ensureMe(): Promise<Me> {
  const me = await getMe();
  if (me) return me;
  const r = await call<{ user: Me }>('/api/auth/sign-in/anonymous', { method: 'POST', body: {} });
  return r.user;
}

export const signUp = (email: string, password: string, name: string, birthDate: string) =>
  call<{ user: Me }>('/api/auth/sign-up/email', { method: 'POST', body: { email, password, name, birthDate } });
export const signIn = (email: string, password: string) =>
  call<{ user: Me }>('/api/auth/sign-in/email', { method: 'POST', body: { email, password } });
export async function signOut() {
  await call('/api/auth/sign-out', { method: 'POST', body: {} }).catch(() => {});
  await setToken(null);
}
export const updateName = (name: string) => call('/api/auth/update-user', { method: 'POST', body: { name } });

export interface ChallengeEntry { name: string; solved: number; tiebreakMs: number; me: boolean; words?: EntryWord[] }
export interface ServerChallenge {
  id: string; curve: Curve; seed: number; quizIds: string[]; played: boolean;
  creator: { name: string; me: boolean }; entries: ChallengeEntry[];
}
export interface ChallengeSummary {
  id: string; curve: Curve; createdAt: string; creatorName: string; mine: boolean;
  my: Score | null; players: number; leader: { name: string; solved: number; tiebreakMs: number } | null;
}

export const createChallenge = (curve: Curve) => call<{ id: string; curve: Curve; seed: number; quizIds: string[] }>('/api/challenges', { method: 'POST', body: { curve } });
export const getChallenge = (id: string) => call<ServerChallenge>(`/api/challenges/${id}`);
export const submitEntry = (id: string, name: string, words: EntryWord[]) =>
  call<{ solved: number; tiebreakMs: number }>(`/api/challenges/${id}/entries`, { method: 'POST', body: { name, words } });
export const myChallenges = () => call<ChallengeSummary[]>('/api/me/challenges');

// ---- Amici ----
export interface Friend { id: string; name: string; online?: boolean }
export interface Invite { id: number; kind: 'challenge' | 'duel'; ref: string; from: Friend; at: string }
export interface FriendsOverview { code: string; friends: Friend[]; incoming: Friend[]; outgoing: Friend[]; invites: Invite[] }

export const friendsOverview = () => call<FriendsOverview>('/api/friends');
export const addFriend = (code: string) => call<{ status: 'pending' | 'accepted' }>('/api/friends', { method: 'POST', body: { code } });
export const acceptFriend = (id: string) => call(`/api/friends/${id}/accept`, { method: 'POST', body: {} });
export const removeFriend = (id: string) => call(`/api/friends/${id}/remove`, { method: 'POST', body: {} });
export const sendInvites = (to: string[], kind: Invite['kind'], ref: string) =>
  call<{ sent: number }>('/api/invites', { method: 'POST', body: { to, kind, ref } });
export const markInviteSeen = (id: number) => call(`/api/invites/${id}/seen`, { method: 'POST', body: {} });

// ---- Sicurezza e video ----
export const videoStatus = () => call<{ ok: boolean; reason?: 'guest' | 'age' }>('/api/me/video');
export const turnServers = () => call<{ iceServers: RTCIceServer[] }>('/api/turn');
export const blockUser = (id: string) => call(`/api/users/${id}/block`, { method: 'POST', body: {} });
export const unblockUser = (id: string) => call(`/api/users/${id}/unblock`, { method: 'POST', body: {} });
export const reportUser = (id: string, reason: string, context?: string) =>
  call(`/api/users/${id}/report`, { method: 'POST', body: { reason, context } });
export const listBlocked = () => call<Friend[]>('/api/me/blocked');

// ---- Notifications (bell) ----
export type { AppNotification, NotificationsResponse } from '@lexfaceoff/game-core';
export const getNotifications = () => call<NotificationsResponse>('/api/me/notifications');
export const markNotificationsSeen = () => call('/api/me/notifications/seen', { method: 'POST', body: {} });
export const dismissNotification = (id: string) => call('/api/me/notifications/dismiss', { method: 'POST', body: { id } });
