import { describe, expect, it } from 'vitest';
import { Room, callActive, roomCode, seededRandom, type GameQuiz } from '../src';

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

  it('audio/video: each player decides, the call needs one camera and the server verdict', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(4));
    room.join('a', 'A', 'ua', true);
    expect(room.needsAvCheck()).toBe(false);
    room.join('b', 'B', 'ub', false);
    expect(room.snap.players.map((p) => [p.camera, p.mic])).toEqual([[false, true], [false, false]]);
    expect(room.needsAvCheck()).toBe(true);
    room.setAvVerdict(true);
    expect(callActive(room.snap)).toBe(false);
    // Only one camera is enough: the other player sees and hears without turning anything on.
    expect(room.setMedia('a', { camera: true })).toBe(true);
    expect(callActive(room.snap)).toBe(true);
    room.disconnect('b');
    expect(callActive(room.snap)).toBe(false);
    room.join('b', 'B', 'ub');
    expect(callActive(room.snap)).toBe(true);
    expect(room.setMedia('a', { camera: true })).toBe(false);
  });

  it('audio/video denied: cameras go off and cannot be turned on', () => {
    const room = Room.create(pool, 'X');
    room.join('a', 'A', 'ua'); room.join('b', 'B', 'ub');
    room.setMedia('a', { camera: true });
    room.setAvVerdict(false, 'age');
    expect(room.snap.players[0]!.camera).toBe(false);
    expect(room.setMedia('a', { camera: true })).toBe(false);
    expect(room.setMedia('a', { mic: true })).toBe(true);
    expect(room.snap.avDenied).toBe('age');
  });

  it('random opponents: no camera at all', () => {
    const room = Room.create(pool, 'X');
    room.snap.random = true;
    room.join('a', 'A', 'ua'); room.join('b', 'B', 'ub');
    expect(room.setMedia('a', { camera: true })).toBe(false);
    expect(room.setMedia('a', { mic: true })).toBe(true);
    expect(callActive(room.snap)).toBe(false);
  });

  it('the camera is decided before the match: during it only who started with it can toggle it', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(6));
    room.join('a', 'A', 'ua'); room.join('b', 'B', 'ub');
    room.setAvVerdict(true);
    room.setMedia('a', { camera: true });
    room.ready('a', 0); room.ready('b', 0);
    expect(room.setMedia('b', { camera: true })).toBe(false);
    expect(room.setMedia('a', { camera: false })).toBe(true);
    expect(room.setMedia('a', { camera: true })).toBe(true);
    room.quit('a');
    // Match over: back in the waiting room everyone can decide again.
    expect(room.setMedia('b', { camera: true })).toBe(true);
  });

  it('codici stanza', () => {
    expect(roomCode(seededRandom(1))).toMatch(/^[A-Z2-9]{5}$/);
  });
});

describe('tournament room', () => {
  it('admits only the two players of the match and has no rematch', () => {
    const room = Room.create(pool, 'TOUR1', 'progressiva', () => 0.3, { tournament: { id: 't', matchId: 'r0-0', uids: ['u1', 'u2'] } });
    expect(room.join('x', 'Intruso', 'u9')).toBeNull();
    expect(room.join('x', 'Ospite')).toBeNull();
    expect(room.join('a', 'Anna', 'u1')).toBe(0);
    expect(room.join('b', 'Bruno', 'u2')).toBe(1);
    room.ready('a', 0);
    room.ready('b', 0);
    expect(room.snap.games).toBe(1);
    room.quit('a');
    expect(room.snap.match?.phase).toBe('over');
    room.ready('a', 1);
    room.ready('b', 1);
    expect(room.snap.games).toBe(1);
    expect(room.snap.players.every((p) => !p.ready)).toBe(true);
  });
});

describe('random room', () => {
  it('never turns a camera on between strangers', () => {
    const room = Room.create(pool, 'ABCDE', 'progressiva', undefined, { random: true });
    room.join('a', 'A', 'u1');
    room.join('b', 'B', 'u2');
    expect(room.snap.random).toBe(true);
    expect(room.setMedia('a', { camera: true })).toBe(false);
    expect(room.snap.players.some((p) => p.camera)).toBe(false);
  });
});

describe('vista oscurata della stanza', () => {
  it('la vista non contiene la parola né l’ordine, ma ha la maschera', () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(5));
    room.join('a', 'A'); room.join('b', 'B');
    room.ready('a', 0); room.ready('b', 0);
    room.tick(3000);
    const now = room.snap.match!.word!.startedAt;
    const view = room.view(now);
    const word = room.snap.match!.word!.quiz.word; // la clue nel pool di test coincide con la parola, quindi non uso il JSON
    expect(view.match!.word).not.toBeNull();
    const vw = view.match!.word as unknown as Record<string, unknown>;
    expect(vw.quiz).toBeUndefined();
    expect(vw.order).toBeUndefined();
    expect(vw.word).toBeUndefined();
    expect(vw.mask as unknown[]).toHaveLength([...word].length);
    // Oltre alla prima lettera, la maschera non rivela il resto della parola all'avvio.
    expect((vw.mask as (string | null)[]).filter(Boolean)).toHaveLength(1);
  });
});

describe('what the clients get and who owns a seat', () => {
  const started = () => {
    const room = Room.create(pool, 'X', 'progressiva', seededRandom(11));
    room.join('a', 'A', 'ua'); room.join('b', 'B', 'ub');
    room.ready('a', 0); room.ready('b', 0);
    room.tick(3000);
    return room;
  };

  it('the view never carries the seed of the deck', () => {
    const room = started();
    expect(room.snap.match!.word).not.toBeNull();
    const sent = JSON.stringify(room.view(3000));
    expect(sent).not.toContain('"seed"');
    expect(sent).not.toContain('"deckSeed"');
    expect(sent).not.toContain('"order"');
    // The server keeps them.
    expect(room.snap.deckSeed).toBe(room.snap.match!.seed);
  });

  it("the opponent can't take a seat with the other player's device id", () => {
    const room = started();
    expect(room.join('a', 'B', 'ub')).toBeNull();
    expect(room.snap.players[0]!.uid).toBe('ua');
    // Its own account reconnects as usual.
    room.disconnect('a');
    expect(room.join('a', 'A', 'ua')).toBe(0);
    expect(room.snap.players[0]!.connected).toBe(true);
  });

  it('a tournament player cannot take both seats', () => {
    const room = Room.create(pool, 'T', 'progressiva', seededRandom(3), { tournament: { id: 't', matchId: 'r0-0', uids: ['u1', 'u2'] } });
    expect(room.join('a', 'A', 'u1')).toBe(0);
    expect(room.join('a2', 'A', 'u1')).toBeNull();
    expect(room.join('b', 'B', 'u2')).toBe(1);
  });

  it('attempts that are not text are ignored, not errors', () => {
    const room = started();
    const pid = room.snap.players[room.snap.match!.active]!.pid;
    for (const junk of [null, 42, {}, [1, null, {}], undefined]) expect(room.submit(pid, junk, 3100, true)).toBe('ignored');
  });
});
