import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createMatch, forfeit, resume, startMatch, submit, tick,
  type Deck, type MatchState, type SubmitResult,
} from '@lexfaceoff/game-core';
import type { MatchController } from './controller';

export interface LocalMatchOptions {
  players: { id: string; name: string }[];
  seed: number;
  deck: Deck;
}

/** Partita giocata tutta sul dispositivo: single player o duello sullo stesso dispositivo. */
export function useLocalMatch(opts: LocalMatchOptions): MatchController {
  const { deck } = opts;
  const ref = useRef<MatchState>(startMatch(createMatch({ players: opts.players, seed: opts.seed }), Date.now()));
  const [state, setState] = useState(ref.current);
  const update = useCallback((s: MatchState) => {
    if (s !== ref.current) {
      ref.current = s;
      setState(s);
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => update(tick(ref.current, deck, Date.now())), 50);
    return () => clearInterval(id);
  }, [deck, update]);

  return {
    state,
    now: Date.now,
    local: opts.players.map((_, i) => i),
    online: false,
    submit(text, voice = false): SubmitResult {
      const r = submit(ref.current, deck, text, Date.now(), undefined, voice);
      update(r.state);
      return r.result;
    },
    resume() {
      update(resume(ref.current, deck, Date.now()));
    },
    quit() {
      update(forfeit(ref.current, ref.current.active));
    },
  };
}
