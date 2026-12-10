import type { Env } from './env';

interface IceServer { urls: string | string[]; username?: string; credential?: string }

/**
 * Server ICE per WebRTC. STUN di Cloudflare sempre (gratis); TURN di Cloudflare Realtime se configurato:
 * credenziali temporanee generate per ogni chiamata (valide 2 ore).
 */
export async function iceServers(env: Env): Promise<{ iceServers: IceServer[] }> {
  const stun: IceServer = { urls: 'stun:stun.cloudflare.com:3478' };
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { iceServers: [stun] };
  const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: 7200 }),
  });
  if (!res.ok) return { iceServers: [stun] };
  const data = await res.json<{ iceServers: IceServer | IceServer[] }>();
  return { iceServers: Array.isArray(data.iceServers) ? data.iceServers : [data.iceServers] };
}
