import { DurableObject } from 'cloudflare:workers';
import { buildDeck, nextRevealDeadline, prefixDeck, Run, type Deck, type RunClientMsg, type RunServerMsg, type RunState } from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByIds } from '@lexfaceoff/quiz-data';
import { Pool } from 'pg';
import type { Env } from './env';
import { recordRun, type RunInit } from './runs';

/** A finished run stays this long (the client may reconnect to see the end), then is deleted. */
const KEEP_FINISHED_MS = 10 * 60_000;
/** A run nobody started is dropped after this long (opening it again recreates it). */
const UNSTARTED_TTL_MS = 8 * 24 * 3_600_000;
/** Retry delay when the result could not be stored. */
const RETRY_MS = 30_000;

/**
 * Durable Object of one game in differita, played on the server (one per run, see runs.ts).
 * Holds the words and the game (game-core Run), pushes the redacted view and the letters to its
 * player over a WebSocket, checks the attempts, and stores the result when the game ends.
 * The recording of the game (its events) is deleted as soon as the result is stored.
 */
export class SoloRun extends DurableObject<Env> {
  private meta: RunInit | null = null;
  private run: Run | null = null;
  private lastBroadcast = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.meta = (await ctx.storage.get<RunInit>('meta')) ?? null;
      const state = await ctx.storage.get<RunState>('state');
      if (this.meta && state) this.run = new Run(this.deckOf(this.meta), state);
    });
  }

  private deckOf(m: RunInit): Deck {
    return prefixDeck(quizzesByIds(m.quizIds), buildDeck(getQuizzes('it'), m.seed, m.curve));
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      // Idempotent: reopening a run keeps the game already there.
      if (this.run) return new Response('ok');
      const init = await req.json<RunInit>();
      this.meta = init;
      this.run = Run.create(this.deckOf(init), { id: init.userId, name: init.name }, init.seed);
      await this.ctx.storage.put('meta', init);
      await this.save();
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket expected', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (!this.run || !this.meta) {
      this.send(server, { t: 'error', code: 'not-found' });
      server.close(4004, 'not-found');
    } else if (req.headers.get('X-User-Id') !== this.meta.userId) {
      this.send(server, { t: 'error', code: 'forbidden' });
      server.close(4003, 'forbidden');
    } else {
      // One connection per run: the newest wins.
      for (const other of this.ctx.getWebSockets()) if (other !== server) other.close(4000, 'replaced');
      this.run.tick(Date.now());
      this.push(server);
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const run = this.run;
    if (!run || typeof data !== 'string') return;
    let msg: RunClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return this.send(ws, { t: 'error', code: 'bad-request' });
    }
    if (!msg || typeof msg !== 'object') return this.send(ws, { t: 'error', code: 'bad-request' });
    const now = Date.now();
    if (msg.t === 'ping') return this.send(ws, { t: 'pong', c: msg.c, s: now });
    run.tick(now);
    if (msg.t === 'start') run.start(now);
    else if (msg.t === 'cancel') run.cancel(now);
    else if (msg.t === 'quit') run.quit(now);
    else if (msg.t === 'submit') {
      const result = run.submit(msg.text, now, msg.voice === true);
      this.send(ws, { t: 'answer', result, serverNow: now });
    }
    await this.save();
    this.broadcast();
  }

  async alarm() {
    const run = this.run;
    if (!run) return;
    const now = Date.now();
    if (await this.ctx.storage.get<boolean>('reported')) {
      if (now >= ((await this.ctx.storage.get<number>('dropAt')) ?? 0)) await this.drop();
      else await this.save();
      return;
    }
    if (run.state.match.phase === 'countdown' && run.state.match.phaseUntil === null) {
      if (now - ((await this.ctx.storage.get<number>('created')) ?? now) > UNSTARTED_TTL_MS) return this.drop();
    }
    const changed = run.tick(now);
    const letter = this.letterDue(now);
    // Saved first: when the game ends, the client sees the end only once the result is stored.
    await this.save();
    if (changed || letter) this.broadcast();
  }

  private async drop() {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, 'gone');
    await this.ctx.storage.deleteAll();
    this.run = null;
    this.meta = null;
  }

  /** True if a new letter appeared since the last push. */
  private letterDue(now: number): boolean {
    const m = this.run?.state.match;
    if (!m || m.phase !== 'playing' || !m.word) return false;
    const reveal = nextRevealDeadline(m, this.lastBroadcast);
    return reveal !== null && now >= reveal;
  }

  /** Stores the result of the finished game; then the recording is deleted. */
  private async report(): Promise<boolean> {
    const run = this.run;
    const result = run?.result();
    if (!run || !result || !this.meta) return false;
    const pool = new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
    try {
      if (!(await recordRun(pool, this.meta.runId, result))) return false;
    } catch (e) {
      console.error('run result', e);
      return false;
    } finally {
      this.ctx.waitUntil(pool.end());
    }
    // "A partita conclusa la registrazione si cancella": only the final state stays, briefly.
    run.state = { ...run.state, events: [] };
    await this.ctx.storage.put('reported', true);
    await this.ctx.storage.put('dropAt', Date.now() + KEEP_FINISHED_MS);
    return true;
  }

  private async save() {
    const run = this.run;
    if (!run) return;
    if (!(await this.ctx.storage.get<number>('created'))) await this.ctx.storage.put('created', Date.now());
    let next: number;
    if (run.over) {
      const reported = (await this.ctx.storage.get<boolean>('reported')) || (await this.report());
      next = reported ? (await this.ctx.storage.get<number>('dropAt'))! : Date.now() + RETRY_MS;
    } else {
      next = run.nextAlarm(Date.now()) ?? Date.now() + UNSTARTED_TTL_MS;
    }
    await this.ctx.storage.put('state', run.state);
    await this.ctx.storage.setAlarm(next);
  }

  private broadcast() {
    for (const ws of this.ctx.getWebSockets()) this.push(ws);
  }

  private push(ws: WebSocket) {
    if (!this.run) return;
    const now = Date.now();
    this.lastBroadcast = now;
    this.send(ws, { t: 'run', match: this.run.view(now), serverNow: now });
  }

  private send(ws: WebSocket, msg: RunServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* already closed */
    }
  }
}
