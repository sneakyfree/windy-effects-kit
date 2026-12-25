# The feed: what a pack gets and what it sends

The stage opens your page in a locked frame and gives it one object: `window.windyEffect.port`, a `MessagePort`. Everything comes and goes there. The exact shapes are in `contracts/windy.effect-feed.v1.schema.json`.

```js
const port = window.windyEffect.port;
let voice = { level: 0, pitch: 0.35, edge: 0, beat: 0 };
port.onmessage = ({ data }) => {
  if (data.type === 'hello') setup(data.display, data.device, data.settings, data.seed);
  else if (data.type === 'voice') voice = data;                       // keep the newest, draw in requestAnimationFrame
  else if (data.type === 'moment' && data.name === 'paste') finish(data.wordCount);
  else if (data.type === 'moment' && data.name === 'cancel') fadeOut();
  else if (data.type === 'settings') apply(data.settings);
  else if (data.type === 'device') resize(data.display, data.device);
  else if (data.type === 'bye') stop();
};
port.postMessage({ type: 'ready' });                                  // after your first picture
setInterval(() => port.postMessage({ type: 'state', fps }), 1000);    // about once a second, always
// when the finish is over: port.postMessage({ type: 'done' });
```

## What you get

**`hello`**, once, first.

| Field | What |
|---|---|
| `display` | `{ w, h, dpr }`: your size in CSS pixels, and the pixel ratio. Size everything from this. |
| `device` | `{ kind, os, form, orientation, battery_saver }`. `kind` is `desktop` or `phone`. Draw less on a phone, and less again with `battery_saver`. |
| `settings` | `intensity` 0 to 1, `volume` 0 to 1, `reduce_flashing`, `reduce_motion`, `quality` 1 (full) to 3 (lightest) |
| `seed` | Take your random numbers from this, so that the same voice gives the same pictures. Every start gets another one, so leave some room below the limit for flashing. |
| `allow` | `{ words, caret }`: what the person allowed this pack |
| `feed`, `pack_id`, `os` | `1`, your id, the same as `device.os` |

**`voice`**, about 60 times a second while the person speaks. Never the sound.

| Field | What |
|---|---|
| `level` | 0 to 1: how loud, measured against this person's own quiet and loud |
| `pitch` | 0 to 1: low to high. It keeps its last value in a pause. |
| `edge` | 0 to 1: how sharp the sound is, as in s, t, k |
| `beat` | 1 when a syllable starts, back to 0 in about a third of a second |
| `t` | milliseconds since the start |

**`moment`**: something happened. Each has `name` and `t`. Ignore the ones you do not need.

| `name` | When | Also has |
|---|---|---|
| `start` | the person begins. It can come again before you are done: start over, but let the old finish fade over about a second. Cutting it off is a flash. | |
| `during` | now and then while they speak | `n` |
| `warning` | the recording is nearly at its longest | `secondsLeft` |
| `stop` | they stopped speaking. No more `voice` may come, and the last one need not be silent: let your own level sink to 0 from here | `durationSec` |
| `process` | the words are being worked out; can repeat | `durationSec` |
| `words` | the words are known | `count`, `timings`, and `text` only if allowed |
| `paste` | the words landed: **play your finish** | `wordCount`, and `at` `{ x, y }` only if allowed |
| `send` | they pressed Enter afterwards | |
| `cancel` | nothing landed: end quietly | `reason` |

**`settings`** and **`device`** come again when something changes. Do not start over. **`bye`**: stop drawing.

## What you send

| Message | When |
|---|---|
| `{ type: 'ready' }` | once, after your first picture |
| `{ type: 'state', fps }` | about once a second, the whole time. After 2 seconds of silence the stage closes the pack. |
| `{ type: 'done' }` | when the finish is over and nothing is left to draw: at most 6 seconds after `paste` |

## Flashing

Flashing pictures can cause seizures. The check looks at every single picture of your pack while it plays four scenes, on a computer's screen and a phone's:

- at most **3 flashes in any second**, and no large red ones, whatever the settings;
- at most **1** with `reduce_flashing` on. It is on unless the person turned it off.

How to stay inside:

- A large area never copies the voice. Follow it slowly, up in 0.1 s and down in 0.6 s. Fast speech has 7 syllables a second, and each would be a flash.
- Quick things are thin or small: sparks, lines, drops. **But many small ones together are a large area.** A point flashes when its brightness goes up by a tenth of full white and down again. When a quarter of any 341 x 256 part of the screen does that, it counts, even as fine glitter. Keep moving texture (water, leaves, stars) below that contrast. A swarm that flies flashes each place once for every light that crosses it: tiny bright cores with faint halos, paths that do not cross, launches spread over a second.
- No brightening of the whole screen with `reduce_flashing` on. Drawing everything at 60 % helps.
- Fades are slow: a second or more for anything large. The check looks at your pack over a black page and over a white one, so a see-through scene that fades in or out gets brighter or darker on one of them.
- Every moment counts, `warning` and `send` too. All of them are played.

A scene over the limit comes with a line `where:` the seconds, the part of the screen, and the moment before it. Under the results stands the command that takes pictures of exactly that. Mend it, then run only that part again: `check <folder> --only laptop-reduced`.

## What is behind your pack

Nothing of yours: a black page on the web, and with other stages the person's own screen. So leave see-through what you do not need. A scene that fills the whole screen is allowed; then nothing behind it can be seen until it has faded, so do not keep it longer than its finish. When your person asks for a place, a forest or an ocean, fill the screen. When they ask for a thing, sparks or rain, leave the rest see-through.

## The folder

```
my-pack/
  SKILL.md      name, author, licence, and the effect_pack block
  index.html    the page the stage opens
  main.js       your drawing
  LICENSE       whether others may reuse it
```

Every file you need is in the folder. File names count exactly, capitals too. No script inside the page: put it into a file.
