// The preview page: the pack in the same locked frame as on the web, played by a recorded voice again and again.
import { DEFAULT_SETTINGS, describeDevice, openStage } from '/stage.js';
import { playTake } from '/take.js';

const $ = (id) => document.getElementById(id), WHY = { 'no-load': 'It never said ready. See FEED.md, "What you send".', grabbed: 'It took the keyboard: some code of it calls focus(). Take that out.', silent: 'It was silent for 5 seconds. Send state about once a second.', navigated: 'It left its page. A pack may not do that.', flood: 'It sent more than 120 messages in a second.' };
const [{ packs: [pack] }, take] = await Promise.all(['/packs.json', '/voice/sample-take.json'].map((url) => fetch(url).then((r) => r.json())));
const voice = new Audio('/voice/north-wind.mp3');
let stage = null, stopTake = () => {}, sound = false, again = 0, began = 0, told = 0, inPlay = false;
$('name').textContent = pack.name || pack.id;

const look = () => ({ height: Number($('height').value), color: $('color').value });
function round() {
  stopTake(); voice.pause(); voice.currentTime = 0; began = performance.now();
  if (sound) voice.play().catch(() => { $('note').textContent = 'The browser did not start the sound. Press the button again.'; });
  stopTake = playTake(stage, take, { onEnd: () => { again = setTimeout(round, 6000); } });
}
function start() {
  clearTimeout(again); stopTake(); stage?.close(); $('note').textContent = '';
  $('play').hidden = true; inPlay = false; $('play').textContent = 'Play it';
  stage = openStage({ mount: $('stage'), saved: localStorage.getItem(`saved:${pack.id}`), url: pack.url, packId: pack.id, seed: Math.floor(Math.random() * 1e6), settings: { ...DEFAULT_SETTINGS, intensity: 1, ...look() },
    device: () => ({ ...describeDevice(), ...(innerWidth < 600 ? { kind: 'phone', form: 'phone' } : {}) }),      // a narrow window plays a phone
    onEvent: (e) => { if (e.type === 'ready') $('play').hidden = !e.plays; else if (e.type === 'save') localStorage.setItem(`saved:${pack.id}`, e.data); else if (e.type === 'failed') { stopTake(); clearTimeout(again); $('note').textContent = `The stage closed the pack. ${WHY[e.why] || e.why}`; } else if (e.type === 'state') $('say').textContent = `${Math.round(e.fps)} pictures a second`; } });
  round(); $('start').textContent = 'Start again';
}
// A file of the effect changed: play the new one, once the folder is quiet for a second (an agent often writes several files).
const state = () => fetch(`/changed?id=${pack.id}`).then((r) => (r.ok ? r.text() : null), () => null);
let shown = await state(), last = shown;
setInterval(async () => {
  const now = await state(), quiet = now === last;
  if (now === null) return;      // the preview was stopped; it may come back
  last = now;
  if (!quiet || now === shown) return;
  shown = now;
  if (!stage) return;
  start(); clearTimeout(told); $('live').textContent = 'The effect was changed. This is the new one.'; told = setTimeout(() => { $('live').textContent = ''; }, 5000);
}, 1000);
$('start').onclick = start;
$('sound').onclick = () => { sound = !sound; $('sound').textContent = sound ? 'Turn sound off' : 'Turn sound on'; $('sound').setAttribute('aria-pressed', sound); if (stage) start(); };
$('cancel').onclick = () => { if (!stage) return; stopTake(); voice.pause(); clearTimeout(again); stage.send({ type: 'moment', name: 'cancel', t: performance.now() - began, reason: 'esc' }); };
// A game: it hears of mouse, touch and game keys only while this is pressed; the recorded voice rests.
$('play').onclick = () => { inPlay = !inPlay; $('play').textContent = inPlay ? 'Stop playing' : 'Play it'; clearTimeout(again); stopTake(); voice.pause(); if (inPlay) stage.send({ type: 'moment', name: 'start', t: 0 }); stage.play(inPlay); if (!inPlay) round(); };
for (const id of ['height', 'color']) $(id).oninput = () => stage?.settings(look());
