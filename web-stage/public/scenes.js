// The scenes a pack is tried in, as messages of the feed: used by the trial run (tools/check/trial.mjs) and by the check in a page (check-files.js).
import { takeMessages } from './take.js';

export const FPS = 60;

/** Loud speech, `rate` syllables a second, the pitch jumping with every one. */
export function shout({ rate, seconds, everySeconds = 0, talkSeconds = seconds, words }) {
  const messages = [{ type: 'moment', name: 'start', t: 0 }];
  for (let i = 0; i < seconds * FPS; i++) {
    const t = (i * 1000) / FPS, into = everySeconds ? t % (everySeconds * 1000) : t, syllable = (t % (1000 / rate)) / (1000 / rate);
    if (into < talkSeconds * 1000) messages.push({ type: 'voice', t, level: 0.12 + 0.88 * Math.exp(-syllable * 3.2), pitch: Math.floor((t * rate) / 1000) % 2 ? 0.95 : 0.45, edge: i % 40 < 6 ? 0.8 : 0.05, beat: syllable < 0.1 ? 1 : 0 });
  }
  for (let s = everySeconds; everySeconds && s < seconds; s += everySeconds) messages.push({ type: 'moment', name: 'start', t: s * 1000 });
  for (let s = 0; s < seconds; s += everySeconds || seconds) {
    const t = (s + talkSeconds) * 1000;
    messages.push({ type: 'moment', name: 'stop', t, durationSec: talkSeconds }, { type: 'moment', name: 'paste', t: t + 1, wordCount: words });
  }
  return messages.sort((a, b) => a.t - b.t);
}
/** Every moment of the feed (FEED.md in the kit), each with time to show itself. */
function everyMoment() {
  const speech = shout({ rate: 4, seconds: 7.8 }).filter((m) => m.type === 'voice').map((m) => (m.t < 3000 || (m.t >= 5000 && m.t < 5800) ? { ...m, level: m.level * 0.6 } : { ...m, level: 0, edge: 0, beat: 0 }));
  const moments = [['start', 0], ['during', 300, { n: 1 }], ['warning', 600, { secondsLeft: 30 }], ['warning', 1800, { secondsLeft: 15 }], ['stop', 3000, { durationSec: 3 }],
    ['process', 3050, { durationSec: 3 }], ['process', 3400, { durationSec: 3 }], ['words', 3500, { count: 12, timings: Array.from({ length: 12 }, (_, i) => ({ t0: 200 + i * 220, t1: 380 + i * 220 })) }], ['paste', 3500, { wordCount: 12 }], ['send', 4300],
    ['start', 5000], ['cancel', 5800, { reason: 'error' }]].map(([name, t, more]) => ({ type: 'moment', name, t, ...more }));
  return [...speech, ...moments].sort((a, b) => a.t - b.t);
}
/** A silence first, then talking: for pictures. */
export const silence = () => ({ name: 'a silence of 3 s, then talking', messages: shout({ rate: 4, seconds: 6, words: 12 }).map((m) => (m.type === 'voice' && m.t < 3000 ? { ...m, level: 0, edge: 0, beat: 0 } : m)), finish: true });
/** take: voice/short-take.json. finish: the pack is expected to say that it is done. */
export const everyScene = (take) => [
  { name: 'a sentence', messages: takeMessages(take), finish: true },
  { name: 'shouting, 7 syllables a second, then 140 words', messages: shout({ rate: 7, seconds: 3, words: 140 }), finish: true },
  { name: 'a new start every 1.6 s, before the finish is over', messages: shout({ rate: 4, seconds: 6.4, everySeconds: 1.6, talkSeconds: 0.9, words: 140 }) },
  { name: 'every moment there is', messages: everyMoment() },
];
