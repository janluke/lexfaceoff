import { useEffect, useMemo, useRef, useState } from 'react';
import type { RedactedMatch, RunClientMsg } from '@lexfaceoff/game-core';
import type { MatchController, SubmitFeedback } from './controller';
import { connectRun, type Connection } from './online';
import { getToken } from './api';

/**
 * A game in differita played on the server (duel, challenge, tournament match): like the live duel,
 * the client gets the redacted view (no word, letters pushed by the server) and sends its attempts.
 * The countdown starts when the screen opens (the microphone was asked before).
 */
export function useRunMatch(runId: string): { ctl: MatchController | null; error: string | null; cancel: () => void } {
  const [match, setMatch] = useState<RedactedMatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const conn = useRef<Connection<RunClientMsg> | null>(null);

  useEffect(() => {
    let live = true;
    void getToken().catch(() => null).then((token) => {
      if (!live) return;
      conn.current = connectRun(runId, token, {
        onMessage: (msg) => {
          if (msg.t === 'run') setMatch(msg.match);
          else if (msg.t === 'error') setError(msg.code);
        },
        onStatus: (s, detail) => {
          if (s === 'open') {
            setError(null);
            conn.current?.send({ t: 'start' });
          } else if (s === 'error') setError(detail ?? 'disconnected');
        },
      });
    });
    return () => {
      live = false;
      conn.current?.close();
    };
  }, [runId]);

  const ctl = useMemo<MatchController | null>(() => {
    const c = conn.current;
    if (!match || !c) return null;
    return {
      state: match,
      now: () => Date.now() + c.offset(),
      local: [0],
      online: true,
      submit(text, voice = false): SubmitFeedback {
        // The client doesn't have the word: the server decides, the updated state tells the outcome.
        if (!match.word || match.phase !== 'playing') return 'ignored';
        c.send({ t: 'submit', text, voice });
        return 'pending';
      },
      quit: () => c.send({ t: 'quit' }),
      resume: () => {},
    };
  }, [match]);

  /** Leaving during the countdown: the server puts the game back to "not started". */
  const cancel = () => {
    conn.current?.send({ t: 'cancel' });
    conn.current?.close();
  };

  return { ctl, error, cancel };
}
