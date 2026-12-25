/*
 * A recorded take: the five numbers of a voice and the moments around it, never the sound.
 *   { schema: 'windy.take.v1', durationMs, frames: [[t, level, pitch, edge, beat], ...], moments: [{ name, t, ... }] }
 * playTake sends it to a stage on the page's own clock and returns stop().
 */
export function takeMessages(take) {
  const voice = take.frames.map(([t, level, pitch, edge, beat]) => ({ type: 'voice', t, level, pitch, edge, beat }));
  const moments = take.moments.map((moment) => ({ type: 'moment', ...moment }));
  return [...moments, ...voice].sort((a, b) => a.t - b.t || (a.type === 'moment' ? -1 : 1) - (b.type === 'moment' ? -1 : 1));
}

export function playTake(stage, take, { onEnd = () => {} } = {}) {
  const messages = takeMessages(take);
  let next = 0, raf = 0, from = null;
  const step = (now) => {
    if (from === null) from = now;
    const t = now - from;
    let voice = null;
    while (next < messages.length && messages[next].t <= t) {
      const message = messages[next++];
      if (message.type === 'voice') voice = message;      // after a hiccup only the newest voice counts...
      else stage.send(message);                           // ...but a moment is never dropped
    }
    if (voice) stage.send(voice);
    if (next < messages.length) raf = requestAnimationFrame(step); else onEnd();
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
