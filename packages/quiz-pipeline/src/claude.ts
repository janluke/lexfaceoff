import Anthropic from '@anthropic-ai/sdk';

/**
 * Nomi accettati per la chiave API. Il nome standard ANTHROPIC_API_KEY non si può usare
 * nell'ambiente di Jan, quindi la chiave arriva con un nome del progetto.
 */
export const API_KEY_VARS = ['LEXFACEOFF_ANTHROPIC_API_KEY', 'LEXFACEOFF_ANTHROPIC_KEY', 'LEXFACEOFF_ANTHOPIC_KEY'] as const;

export function createClient(): Anthropic {
  const name = API_KEY_VARS.find((v) => process.env[v]);
  if (!name) throw new Error(`Chiave API mancante: imposta una di ${API_KEY_VARS.join(', ')}`);
  return new Anthropic({
    apiKey: process.env[name]!,
    // Esplicito: nell'ambiente di sviluppo ANTHROPIC_BASE_URL può puntare a un proxy diverso.
    baseURL: process.env.LEXFACEOFF_ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com',
    maxRetries: 4,
  });
}

/** Prezzi in dollari per milione di token (input, output), per stimare la spesa. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-fable-5-2': [8, 40],
};

export class Usage {
  input = 0;
  output = 0;
  cacheRead = 0;
  cacheWrite = 0;
  calls = 0;
  dollars = 0;
  add(model: string, u: Anthropic.Beta.BetaUsage) {
    const [pin, pout] = PRICES[model] ?? [0, 0];
    const cr = u.cache_read_input_tokens ?? 0;
    const cw = u.cache_creation_input_tokens ?? 0;
    this.calls++;
    this.input += u.input_tokens;
    this.output += u.output_tokens;
    this.cacheRead += cr;
    this.cacheWrite += cw;
    this.dollars += (u.input_tokens * pin + cw * pin * 1.25 + cr * pin * 0.1 + u.output_tokens * pout) / 1e6;
  }
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface JsonCall {
  client: Anthropic;
  model: string;
  effort: Effort;
  system: string;
  user: string;
  schema: Record<string, unknown>;
  usage: Usage;
}

/**
 * Una richiesta con uscita JSON vincolata dallo schema (structured outputs).
 * Il system prompt è in cache: è identico per tutte le richieste dello stesso tipo.
 */
export async function callJson<T>(c: JsonCall): Promise<T> {
  const stream = c.client.beta.messages.stream({
    model: c.model,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [{ type: 'text', text: c.system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: c.user }],
    output_config: { effort: c.effort, format: { type: 'json_schema', schema: c.schema } },
  });
  const msg = await stream.finalMessage();
  c.usage.add(c.model, msg.usage);
  if (msg.stop_reason === 'refusal') throw new Error(`Richiesta rifiutata (${msg.stop_details?.category ?? 'senza categoria'})`);
  if (msg.stop_reason === 'max_tokens') throw new Error('Risposta troncata (max_tokens)');
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  return JSON.parse(text) as T;
}
