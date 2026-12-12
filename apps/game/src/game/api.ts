import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { Curve, EntryWord, FriendPresence, NotificationsResponse, Score } from '@lexfaceoff/game-core';
import { serverUrl } from './online';

/** Client for accounts (Better Auth, bearer token) and every online feature. There are no guests. */
const TOKEN_KEY = 'lfo.token';
let token: string | null = null;
let loaded = false;

export interface Me {
  id: string;
  name: string;
  email: string;
  /** Unique username; a "~" placeholder right after a Google sign-up, until the player picks one. */
  /** "YYYY-MM-DD"; missing right after a Google sign-up, until the player completes the profile. */
  birthDate?: string | null;
  avatarColor?: string | null;
}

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

/** Server error codes that mean "open the account sheet" rather than "show an error". */
export const isAccountError = (e: unknown) =>
  e instanceof ApiError && (e.code === 'unauthorized' || e.code === 'profile-incomplete');

export async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const base = serverUrl();
  if (!base) throw new ApiError(0, 'no-server');
  const t = await getToken();
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    // On the web the Google sign-in leaves a session cookie: send it so the token can be picked up.
    credentials: Platform.OS === 'web' ? 'include' : undefined,
  });
  const newToken = res.headers.get('set-auth-token');
  if (newToken) await setToken(newToken);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.code ?? data.error ?? data.message ?? `HTTP ${res.status}`);
  return data as T;
}

/** Current account, or null when signed out. A web session cookie (Google) is turned into a token. */
export async function getMe(): Promise<Me | null> {
  const hadToken = !!(await getToken());
  if (!hadToken && Platform.OS !== 'web') return null;
  const s = await call<{ user: Me; session: { token: string } } | null>('/api/auth/get-session');
  if (!s?.user) {
    if (hadToken) await setToken(null);
    return null;
  }
  if (!hadToken && s.session?.token) await setToken(s.session.token);
  return s.user;
}

/** Whether a username is free (the player's own one counts as free). Works before signing up. */
export const usernameStatus = (name: string) =>
  call<{ valid: boolean; available: boolean }>(`/api/username?name=${encodeURIComponent(name)}`);

/** What the server offers for signing in (Google only when configured on the server). */
export const serverInfo = () => call<{ ok: boolean; google?: boolean }>('/api/health');

export const signUp = (p: { email: string; password: string; name: string; birthDate: string; avatarColor?: string }) =>
  call<{ user: Me }>('/api/auth/sign-up/email', { method: 'POST', body: p });
export const signIn = (email: string, password: string) =>
  call<{ user: Me }>('/api/auth/sign-in/email', { method: 'POST', body: { email, password, rememberMe: true } });

/** Web only: starts the Google sign-in; the page comes back to `returnTo` with a session cookie. */
export async function googleSignInUrl(returnTo: string) {
  const r = await call<{ url: string }>('/api/auth/sign-in/social', {
    method: 'POST', body: { provider: 'google', callbackURL: returnTo, errorCallbackURL: returnTo, disableRedirect: true },
  });
  return r.url;
}

export async function signOut() {
  await call('/api/auth/sign-out', { method: 'POST', body: {} }).catch(() => {});
  await setToken(null);
}

/** Name, avatar color and (once only, if missing) birth date. */
export const updateProfile = (p: { name?: string; avatarColor?: string; birthDate?: string }) =>
  call<{ status: boolean }>('/api/auth/update-user', { method: 'POST', body: p });

/** Deletes the account and everything linked to it. Email accounts confirm with the password. */
export async function deleteAccount(password?: string) {
  await call('/api/auth/delete-user', { method: 'POST', body: password ? { password } : {} });
  await setToken(null);
}

/** Sign-in methods of the account ("credential" = email and password, "google"). */
export const listAccounts = () => call<{ providerId: string }[]>('/api/auth/list-accounts');

export interface OnlineStats { games: number; solved: number; avgSolveMs: number | null }
export const onlineStats = () => call<OnlineStats>('/api/me/stats');

/** Creates a live duel room (needs an account). */
export const createRoom = (curve: Curve) => call<{ code: string }>('/api/rooms', { method: 'POST', body: { curve } }).then((r) => r.code);

export interface ChallengeEntry { name: string; solved: number; tiebreakMs: number; me: boolean; words?: { outcome: 'solved' | 'timeout'; ms: number }[] }
export interface ServerChallenge {
  id: string; curve: Curve; played: boolean;
  creator: { name: string; me: boolean }; entries: ChallengeEntry[];
  /** The words, only once you have played. */
  quizzes?: { word: string; clue: string }[];
}
/** A challenge to play: the game runs on the server, the client gets only its id. */
export interface ChallengeStart { runId: string; curve: Curve; creator: { name: string } }
export interface ChallengeSummary {
  id: string; curve: Curve; createdAt: string; creatorName: string; mine: boolean;
  my: Score | null; players: number; leader: { name: string; solved: number; tiebreakMs: number } | null;
}

/**
 * Creates a challenge. With `words` (a game just played alone) its words open the challenge and its
 * result enters the leaderboard; the link carries only the challenge id.
 */
export const createChallenge = (curve: Curve, words?: EntryWord[]) =>
  call<{ id: string; curve: Curve }>('/api/challenges', { method: 'POST', body: { curve, words } });
export const getChallenge = (id: string) => call<ServerChallenge>(`/api/challenges/${id}`);
/** Plays a challenge (once): the game runs on the server. */
export const playChallenge = (id: string) => call<ChallengeStart>(`/api/challenges/${id}/play`, { method: 'POST', body: {} });
export const myChallenges = () => call<ChallengeSummary[]>('/api/me/challenges');

// ---- Friends ----
export interface Friend { id: string; name: string; online?: boolean; presence?: FriendPresence }
export interface Invite { id: number; kind: 'challenge' | 'duel'; ref: string; from: Friend; at: string }
export interface FriendsOverview {
  code: string; hidePresence: boolean; friends: Friend[]; incoming: Friend[]; outgoing: Friend[]; invites: Invite[];
}

export const friendsOverview = () => call<FriendsOverview>('/api/friends');
export const addFriend = (code: string) => call<{ status: 'pending' | 'accepted' }>('/api/friends', { method: 'POST', body: { code } });
export const acceptFriend = (id: string) => call(`/api/friends/${id}/accept`, { method: 'POST', body: {} });
export const removeFriend = (id: string) => call(`/api/friends/${id}/remove`, { method: 'POST', body: {} });
export const sendInvites = (to: string[], kind: Invite['kind'], ref: string) =>
  call<{ sent: number; invites: { id: number; to: string }[] }>('/api/invites', { method: 'POST', body: { to, kind, ref } });
export const markInviteSeen = (id: number) => call(`/api/invites/${id}/seen`, { method: 'POST', body: {} });
/** The recipient accepts or declines an invite, the sender cancels it; the other person is told live. */
export const closeInvite = (id: number, action: 'accept' | 'decline' | 'cancel') =>
  call(`/api/invites/${id}/${action}`, { method: 'POST', body: {} });
/** Hides or shows the own online status to friends. */
export const setHidePresence = (hidden: boolean) => call<{ hidden: boolean }>('/api/me/presence', { method: 'POST', body: { hidden } });

// ---- Safety and video ----
export const videoStatus = () => call<{ ok: boolean; reason?: 'age' }>('/api/me/video');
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
