import { describe, expect, it } from 'vitest';
import { countByArea, finalizeNotifications, timeDistance, type AppNotification } from '../src';

const now = new Date('2026-12-11T12:00:00Z');
const base = { from: { id: 'u1', name: 'Luca' }, ref: 'x' };

describe('notifications', () => {
  it('sorts newest first and marks what came after the last opening as unread', () => {
    const r = finalizeNotifications([
      { ...base, id: 'a', kind: 'friend-request', at: '2026-12-11T09:00:00Z' },
      { ...base, id: 'b', kind: 'challenge-invite', at: '2026-12-11T11:00:00Z' },
      { ...base, id: 'c', kind: 'match-turn', at: '2026-12-11T10:00:00Z' },
    ], new Date('2026-12-11T09:30:00Z'), now);
    expect(r.items.map((n) => n.id)).toEqual(['b', 'c', 'a']);
    expect(r.items.map((n) => n.unread)).toEqual([true, true, false]);
    expect(r.unread).toBe(2);
  });

  it('treats everything as new if the panel was never opened', () => {
    const r = finalizeNotifications([{ ...base, id: 'a', kind: 'friend-request', at: '2020-01-01T00:00:00Z' }], null, now);
    expect(r.unread).toBe(1);
  });

  it('drops expired items and duplicates', () => {
    const r = finalizeNotifications([
      { ...base, id: 'a', kind: 'duel-invite', at: '2026-12-11T11:40:00Z', expiresAt: '2026-12-11T11:55:00Z' },
      { ...base, id: 'b', kind: 'duel-invite', at: '2026-12-11T11:50:00Z', expiresAt: '2026-12-11T12:05:00Z' },
      { ...base, id: 'b', kind: 'duel-invite', at: '2026-12-11T11:50:00Z' },
    ], null, now);
    expect(r.items.map((n) => n.id)).toEqual(['b']);
  });

  it('counts badges per menu area', () => {
    const items = (['friend-request', 'challenge-invite', 'match-turn', 'tournament-turn', 'duel-invite'] as const)
      .map((kind, i): AppNotification => ({ ...base, id: String(i), kind, at: now.toISOString(), unread: false }));
    expect(countByArea(items)).toEqual({ online: 3, tournaments: 1, friends: 1 });
  });
});

describe('timeDistance', () => {
  const t0 = Date.parse('2026-12-11T12:00:00Z');
  it('buckets distances', () => {
    expect(timeDistance(t0, t0 + 30_000)).toEqual({ unit: 'now', count: 0 });
    expect(timeDistance(t0, t0 + 5 * 60_000)).toEqual({ unit: 'minutes', count: 5 });
    expect(timeDistance(t0 + 59 * 60_000, t0)).toEqual({ unit: 'minutes', count: 59 });
    expect(timeDistance(t0, t0 + 125 * 60_000)).toEqual({ unit: 'hours', count: 2 });
    expect(timeDistance(t0, t0 + 50 * 3_600_000)).toEqual({ unit: 'days', count: 2 });
  });
});

describe('grouped notifications', () => {
  it('count every match of a grouped tournament entry in the badge', () => {
    const n: AppNotification = { ...base, id: 't', kind: 'tournament-turn', at: now.toISOString(), unread: true, count: 4, title: 'Coppa' };
    expect(countByArea([n]).tournaments).toBe(4);
  });
});
