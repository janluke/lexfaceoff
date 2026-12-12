import type { Pool } from 'pg';

/**
 * Anteprima dei link d'invito (WhatsApp, Telegram, ecc.): quando il Worker serve anche l'app web,
 * riscrive i meta Open Graph della pagina in base al link (sfida, amicizia, duello).
 */
export interface OgText { title: string; description: string }

const DEFAULT: OgText = {
  title: 'LexFaceOff, il gioco di parole contro il tempo',
  description: 'Una definizione, le caselle, una lettera ogni 2 secondi. Sfida gli amici: si gioca nel browser, niente da installare.',
};

const parole = (n: number) => (n === 1 ? '1 parola' : `${n} parole`);

export async function ogFor(url: URL, db: () => Pool | null): Promise<OgText> {
  const q = url.searchParams;
  try {
    const stanza = q.get('room') ?? q.get('stanza');
    if (stanza && /^[A-Z2-9]{4,8}$/i.test(stanza)) {
      return { title: 'Duello a LexFaceOff, adesso!', description: `Entra nella stanza ${stanza.toUpperCase()} e sfida chi ti ha invitato. Si gioca nel browser, niente da installare.` };
    }
    const sfida = q.get('challenge') ?? q.get('sfida');
    const pool = sfida || q.get('friend') || q.get('amico') ? db() : null;
    if (sfida && pool && /^[a-z0-9]{6,16}$/.test(sfida)) {
      const { rows } = await pool.query(
        `SELECT u.name, (SELECT max(solved) FROM challenge_entry e WHERE e.challenge_id = c.id) AS best,
           (SELECT count(*) FROM challenge_entry e WHERE e.challenge_id = c.id)::int AS players
         FROM challenge c JOIN "user" u ON u.id = c.creator_id WHERE c.id = $1`, [sfida]);
      const r = rows[0];
      if (r) {
        return {
          title: `${r.name} ti sfida a LexFaceOff`,
          description: r.best !== null
            ? `Record da battere: ${parole(r.best)} in 60 secondi (${r.players} ${r.players === 1 ? 'giocatore' : 'giocatori'}). Stesse parole per te: riesci a fare meglio?`
            : 'Stesse parole per tutti, 60 secondi a testa: vediamo chi ne indovina di più!',
        };
      }
    }
    const amico = q.get('friend') ?? q.get('amico');
    if (amico && pool && /^[A-Z2-9]{5,10}$/i.test(amico)) {
      const { rows } = await pool.query('SELECT u.name FROM profile p JOIN "user" u ON u.id = p.user_id WHERE p.friend_code = $1', [amico.toUpperCase()]);
      if (rows[0]) return { title: `${rows[0].name} ti invita su LexFaceOff`, description: 'Diventate amici e sfidatevi a colpi di parole. Si gioca nel browser, niente da installare.' };
    }
    // Sfida senza server: nome e punteggio stanno nel link.
    const n = q.get('n'), w = q.get('w');
    if (n && w && q.get('q')) {
      return { title: `${n.slice(0, 24)} ti sfida a LexFaceOff`, description: `Record da battere: ${parole(Number(w) || 0)} in 60 secondi. Stesse parole per te: riesci a fare meglio?` };
    }
  } catch {
    /* anteprima generica */
  }
  return DEFAULT;
}

export function rewriteOg(res: Response, url: URL, og: OgText): Response {
  const image = `${url.origin}/og.png`;
  const set = (content: string) => ({ element(el: Element) { el.setAttribute('content', content); } });
  return new HTMLRewriter()
    .on('meta[property="og:title"]', set(og.title))
    .on('meta[property="og:description"]', set(og.description))
    .on('meta[name="description"]', set(og.description))
    .on('meta[property="og:image"]', set(image))
    .on('title', { element(el) { el.setInnerContent(og.title); } })
    .on('head', { element(el) { el.append(`<meta property="og:url" content="${url.href.replace(/"/g, '&quot;')}" />`, { html: true }); } })
    .transform(res);
}
