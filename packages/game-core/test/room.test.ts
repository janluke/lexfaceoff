import { describe, expect, it } from 'vitest';
import { Room, roomCode, seededRandom, type GameQuiz } from '../src';

const pool: GameQuiz[] = ['sera', 'anno', 'naso', 'mare', 'pane', 'luna'].flatMap((w, i) =>
  [1, 2, 3, 4, 5].map((level) => ({ id: `${w}-${level}-${i}`, word: w, clue: w, level })));

describe('stanza online', () => {
  it('due giocatori, partita alla pronti di entrambi', () => {
    const room = Room.create(pool, 'ABCDE', 'progressiva', seededRandom(3));
    expect(room.join('a', 'Anna')).toBe(0);
    expect(room.join('b', 'Bruno')).toBe(1);
    expect(room.join('c', 'Carla')).toBeNull();
    room.ready('a', 0);
    expect(room.snap.match).toBeNull();
    room.ready('b', 0);
    const m = room.snap.match!;
    expect(m.players.map((p) => p.name)).toEqual(['Anna', 'Bruno']);
    expect(room.nextAlarm()).toBe(3000);
    expect(room.tick(3000)).toBe(true);
    expect(room.snap.match!.phase).toBe('playing');
  });

  it('solo chi è di turno può rispondere, e il turno passa', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(5));
    room.join('a', 'A'); room.join('b', 'B');
    room.ready('a', 0); room.ready('b', 0);
    room.tick(3000);
    const m = room.snap.match!;
    const active = m.players[m.active]!.id;
    const other = active === 'a' ? 'b' : 'a';
    expect(room.submit(other, m.word!.quiz.word, 4000)).toBe('ignored');
    expect(room.submit(active, 'xxx', 4000)).toBe('wrong');
    expect(room.submit(active, m.word!.quiz.word, 5000)).toBe('correct');
    room.tick(6200);
    expect(room.snap.match!.players[room.snap.match!.active]!.id).toBe(other);
  });

  it('rientro con lo stesso id, abbandono e rivincita', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(9));
    room.join('a', 'A'); room.join('b', 'B');
    room.disconnect('a');
    expect(room.snap.players[0]!.connected).toBe(false);
    expect(room.join('a', 'A')).toBe(0);
    room.ready('a', 0); room.ready('b', 0);
    room.quit('a');
    expect(room.snap.match!.phase).toBe('over');
    expect(room.snap.match!.winner).toBe(1);
    room.ready('a', 10); room.ready('b', 10);
    expect(room.snap.games).toBe(2);
    expect(room.snap.match!.phase).toBe('countdown');
  });

  it('lo stato si ricostruisce da una copia (ibernazione)', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(2));
    room.join('a', 'A'); room.join('b', 'B');
    room.ready('a', 0); room.ready('b', 0);
    room.tick(3000);
    const copy = new Room(pool, JSON.parse(JSON.stringify(room.snap)));
    const w = copy.snap.match!.word!.quiz.word;
    expect(copy.submit(copy.snap.match!.players[copy.snap.match!.active]!.id, w, 4000)).toBe('correct');
  });

  it('video: serve che lo vogliano entrambi, e si spegne se uno esce', () => {
    const room = Room.create(pool, 'X');
    room.join('a', 'A'); room.join('b', 'B');
    expect(room.setVideo('a', true)).toBe(false);
    expect(room.setVideo('b', true)).toBe(true);
    room.snap.videoActive = true;
    room.disconnect('b');
    expect(room.snap.videoActive).toBe(false);
    room.join('b', 'B');
    expect(room.setVideo('a', false)).toBe(false);
  });

  it('codici stanza', () => {
    expect(roomCode(seededRandom(1))).toMatch(/^[A-Z2-9]{5}$/);
  });
});

describe('random room', () => {
  it('never turns the video on between strangers', () => {
    const room = Room.create(pool, 'ABCDE', 'progressiva', undefined, { random: true });
    room.join('a', 'A');
    room.join('b', 'B');
    expect(room.snap.random).toBe(true);
    expect(room.setVideo('a', true)).toBe(false);
    expect(room.setVideo('b', true)).toBe(false);
  });
});
