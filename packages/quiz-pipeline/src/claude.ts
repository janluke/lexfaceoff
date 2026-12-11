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
  /** Le richieste con l'API batch costano la metà. */
  batchDiscount = false;
  add(model: string, u: Anthropic.Beta.BetaUsage | Anthropic.Usage) {
    const [pin, pout] = PRICES[model] ?? [0, 0];
    const cr = u.cache_read_input_tokens ?? 0;
    const cw = u.cache_creation_input_tokens ?? 0;
    this.calls++;
    this.input += u.input_tokens;
    this.output += u.output_tokens;
    this.cacheRead += cr;
    this.cacheWrite += cw;
    const d = (u.input_tokens * pin + cw * pin * 1.25 + cr * pin * 0.1 + u.output_tokens * pout) / 1e6;
    this.dollars += this.batchDiscount ? d / 2 : d;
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

export interface JsonRequest {
  id: string;
  system: string;
  user: string;
  schema: Record<string, unknown>;
}

export interface RunnerOptions {
  client: Anthropic;
  model: string;
  effort: Effort;
  usage: Usage;
  /** Usa l'API Message Batches: metà prezzo, risultati di solito entro un'ora. */
  batchApi: boolean;
  concurrency: number;
  log: (msg: string) => void;
  label: string;
  /** Riprende un batch già inviato (id msgbatch_...) invece di crearne uno nuovo: gli id delle richieste devono coincidere. */
  resumeBatchId?: string;
}

/** Esegue più richieste JSON, in diretta o con l'API batch. Le richieste fallite mancano dal risultato. */
export async function runJsonRequests<T>(reqs: JsonRequest[], o: RunnerOptions): Promise<Map<string, T>> {
  const out = new Map<string, T>();
  if (reqs.length === 0) return out;
  if (!o.batchApi) {
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < reqs.length) {
        const r = reqs[next++]!;
        try {
          out.set(
            r.id,
            await callJson<T>({ client: o.client, model: o.model, effort: o.effort, system: r.system, user: r.user, schema: r.schema, usage: o.usage }),
          );
        } catch (err) {
          o.log(`  ${o.label} ${r.id} fallita: ${(err as Error).message}`);
        }
        o.log(`  ${o.label} ${++done}/${reqs.length} (spesa ~$${o.usage.dollars.toFixed(2)})`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(o.concurrency, reqs.length) }, worker));
    return out;
  }

  // Message Batches: metà prezzo. Il batch non accetta fallbacks né streaming.
  o.usage.batchDiscount = true;
  const batch = o.resumeBatchId
    ? await o.client.messages.batches.retrieve(o.resumeBatchId)
    : await o.client.messages.batches.create({
        requests: reqs.map((r) => ({
          custom_id: r.id,
          params: {
            model: o.model,
            max_tokens: 32000,
            system: [{ type: 'text' as const, text: r.system, cache_control: { type: 'ephemeral' as const } }],
            messages: [{ role: 'user' as const, content: r.user }],
            output_config: { effort: o.effort, format: { type: 'json_schema' as const, schema: r.schema } },
          },
        })),
      });
  o.log(`  ${o.label}: batch ${batch.id} con ${reqs.length} richieste`);
  for (;;) {
    const b = await o.client.messages.batches.retrieve(batch.id);
    if (b.processing_status === 'ended') break;
    o.log(`  ${o.label}: in corso, ${b.request_counts.succeeded + b.request_counts.errored}/${reqs.length} finite`);
    await new Promise((res) => setTimeout(res, 20_000));
  }
  for await (const r of await o.client.messages.batches.results(batch.id)) {
    if (r.result.type !== 'succeeded') {
      o.log(`  ${o.label} ${r.custom_id}: ${r.result.type}`);
      continue;
    }
    const msg = r.result.message;
    o.usage.add(o.model, msg.usage);
    if (msg.stop_reason !== 'end_turn') {
      o.log(`  ${o.label} ${r.custom_id}: stop ${msg.stop_reason}`);
      continue;
    }
    const text = msg.content.flatMap((bl) => (bl.type === 'text' ? [bl.text] : [])).join('');
    try {
      out.set(r.custom_id, JSON.parse(text) as T);
    } catch {
      o.log(`  ${o.label} ${r.custom_id}: JSON non valido`);
    }
  }
  return out;
}
