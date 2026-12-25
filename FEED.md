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
| `settings` | `intensity` 0 to 1, `volume` 0 to 1, `quality` 1 (full) to 3 (lightest), and `reduce_motion` and `reduce_flashing`: the person's own wishes, usually off. What you do with them is up to you |
| `seed` | Take your random numbers from this, so that the same voice gives the same pictures. Every start gets another one. |
| `allow` | `{ words, caret }`: what the person allowed this pack |
| `feed`, `pack_id`, `os` | `1`, your id, the same as `device.os` |

**The person's own look.** `settings` may also carry `height` (25 to 300, percent of yours), `thickness` (50 to 400, percent of yours), `color` (`#RRGGBB`, `rainbow`, or empty for yours) and `place` (0 the bottom, 100 the middle, `null` for yours). They are missing when the person chose nothing. Follow the ones that make sense for your effect: people love to make it theirs.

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
| `start` | the person begins. It can come again before you are done: start over. | |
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
| `{ type: 'loading', progress }` | only for a large effect: how much is loaded, 0 to 1. You have 10 seconds to say `ready`, and every step forward gives you 10 more. The person sees the percentage. |
| `{ type: 'ready' }` | once, after your first picture. `{ type: 'ready', plays: true }` when it can be played |
| `{ type: 'state', fps }` | about once a second, the whole time. After 5 seconds of silence the stage closes the pack. |
| `{ type: 'done' }` | when the finish is over and nothing is left to draw. The check waits a minute for it |
| `{ type: 'save', data }` | a text of up to 65536 letters that you want back the next time, such as a high score |

## A game

Say `plays: true` with `ready`, and the page shows a button "Play it". When the person presses it you get `{ type: 'play', on: true }`, and `{ type: 'play', on: false }` when they stop. In between come:

| Message | What it says |
|---|---|
| `{ type: 'pointer', id, x, y, down }` | mouse, finger or pen: `x` and `y` are pixels of your page, `down` whether it is pressed, `id` tells two fingers apart. At most once a picture |
| `{ type: 'key', place, down }` | `up`, `down`, `left`, `right` (arrows, or W A S D), `jump` (space), `fire` (Enter), `run` (shift) went down or up |

It is the same on a computer and on a phone with a finger. Your page gets no real clicks and keys, so `addEventListener('keydown')` stays silent. Never call `focus()`: a pack that takes the keyboard is closed at once. A game library that listens for real keys is served by these lines:

```js
const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', jump: 'Space', fire: 'Enter', run: 'ShiftLeft' };
let pressed = false;
function hands(m) {   // call it with every message
  if (m.type === 'key') window.dispatchEvent(new KeyboardEvent(m.down ? 'keydown' : 'keyup', { code: KEY[m.place], key: { jump: ' ', run: 'Shift' }[m.place] || KEY[m.place], bubbles: true }));
  if (m.type === 'pointer') { const kind = m.down === pressed ? 'move' : m.down ? 'down' : 'up'; pressed = m.down; canvas.dispatchEvent(new PointerEvent('pointer' + kind, { pointerId: m.id, clientX: m.x, clientY: m.y, buttons: +m.down, bubbles: true })); }
}
```

The voice goes on while they play: a game that is steered by shouting is welcome. While somebody dictates into another program nobody can play, so the effect must also be worth watching without a hand on it.

What you `save` comes back as `saved` in the next `hello`. It stays on that person's device, and nobody else sees it. There is no `localStorage` in a pack. A pack that is given the words themselves cannot save.

## What is behind your pack

Nothing of yours: a black page on the web, and with other stages the person's own screen. So leave see-through what you do not need. A scene that fills the whole screen is allowed; then nothing behind it can be seen until it has faded, so end it with the finish. It may stay the whole time the person speaks. When your person asks for a place, a forest or an ocean, fill the screen. When they ask for a thing, sparks or rain, leave the rest see-through.

**Sound** is not needed. An effect may make short ones itself with WebAudio, no louder than `volume`, with `sounds: true` in `SKILL.md`. Only when the words land or later: while the person speaks, their microphone would hear it.

## The folder

```
my-pack/
  SKILL.md      name, author, licence, and the effect_pack block
  index.html    the page the stage opens
  main.js       your drawing
  LICENSE       whether others may reuse it
```

Every file you need is in the folder. File names count exactly, capitals too. No script inside the page: put it into a file, and no `eval`. `fetch('engine.wasm')` and the like reach your own folder and nothing else.
