// The bar for flashing, and the proof that a pack was measured against it.
// A pack goes out only with a count of all four runs, all within the bar, of EXACTLY these files.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Which number of FlashCount.worst() may be how high: with "reduce flashing" on, one whole flash a second is the most. */
export const LIMITS = { laptop: ['general', 3], phone: ['general', 3], 'laptop-reduced': ['whole', 1], 'phone-reduced': ['whole', 1] };
export const SCENES_COUNTED = 4;
export const within = (run, got) => got[LIMITS[run][0]] <= LIMITS[run][1] && got.red === 0;

/** One sum over every file of a pack folder: names and contents. */
export function packSum(dir) {
  const sum = createHash('sha256');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/')).sort();
  for (const file of files) { const bytes = readFileSync(join(dir, file)); sum.update(`${file}\n${bytes.length}\n`).update(bytes); }
  return sum.digest('hex');
}

/** Why this pack may not go out, or null. `counts`: { [sum]: { runs: { [run]: { scenes, general, whole, red, ok } } } } */
export function whyNot(dir, counts) {
  const count = counts[packSum(dir)];
  if (!count) return 'its flashes were never counted in this form: run windy-effects.mjs check';
  for (const [run, [which, limit]] of Object.entries(LIMITS)) {
    const got = count.runs[run];
    if (!got) return `the count "${run}" is missing`;
    if (got.scenes !== SCENES_COUNTED) return `the count "${run}" is from an older check (${got.scenes ?? 3} scenes of ${SCENES_COUNTED})`;
    if (!got.ok) return `it did not work in the count "${run}"`;
    if (!(got[which] <= limit)) return `${got[which]} flashes in a second in "${run}", the limit is ${limit}`;
    if (!within(run, got)) return `large red flashes in "${run}"`;
  }
  return null;
}
