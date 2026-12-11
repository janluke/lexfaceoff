// Writes the WAV files that the Android app plays (assets/sounds), rendered by src/sound/synth.ts.
// The browser renders the same sounds at run time. Run after changing synth.ts:
//   pnpm --filter game sounds
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeWav, FILE_SAMPLE_RATE, renderSound, SOUND_IDS } from '../src/sound/synth.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'sounds');
mkdirSync(dir, { recursive: true });
for (const id of SOUND_IDS) {
  const wav = encodeWav(renderSound(id, FILE_SAMPLE_RATE), FILE_SAMPLE_RATE);
  writeFileSync(join(dir, `${id}.wav`), wav);
  console.log(`${id}.wav  ${(wav.length / 1024).toFixed(1)} KB`);
}
