// The preview page: the pack in the same locked frame as on the web, played by a recorded voice again and again.
import { DEFAULT_SETTINGS, describeDevice, openStage } from '/stage.js';
import { playTake } from '/take.js';

const $ = (id) => document.getElementById(id), WHY = { 'no-load': 'It never said ready. See FEED.md, "What you send".', silent: 'It was silent for 2 seconds. Send state about once a second.', navigated: 'It left its page. A pack may not do that.', flood: 'It sent more than 120 messages in a second.' };
const [{ packs: [pack] }, take] = await Promise.all(['/packs.json', '/voice/sample-take.json'].map((url) => fetch(url).then((r) => r.json())));
const voice = new Audio('/voice/north-wind.mp3');
let stage = null, stopTake = () => {}, sound = false, calm = true, again = 0, began = 0;
$('name').textContent = pack.name || pack.id;

function round() {
  stopTake(); voice.pause(); voice.currentTime = 0; began = performance.now();
  if (sound) voice.play().catch(() => { $('note').textContent = 'The browser did not start the sound. Press the button again.'; });
  stopTake = playTake(stage, take, { onEnd: () => { again = setTimeout(round, 6000); } });
}
function start() {
  clearTimeout(again); stopTake(); stage?.close(); $('note').textContent = '';
  stage = openStage({ mount: $('stage'), url: pack.url, packId: pack.id, seed: Math.floor(Math.random() * 1e6), settings: { ...DEFAULT_SETTINGS, intensity: 1, reduce_flashing: calm },
    device: () => ({ ...describeDevice(), ...(innerWidth < 600 ? { kind: 'phone', form: 'phone' } : {}) }),      // a narrow window plays a phone
    onEvent: (e) => { if (e.type === 'failed') { stopTake(); clearTimeout(again); $('note').textContent = `The stage closed the pack. ${WHY[e.why] || e.why}`; } else if (e.type === 'state') $('say').textContent = `${Math.round(e.fps)} pictures a second`; } });
  round(); $('start').textContent = 'Start again';
}
$('start').onclick = start;
$('sound').onclick = () => { sound = !sound; $('sound').textContent = sound ? 'Turn sound off' : 'Turn sound on'; $('sound').setAttribute('aria-pressed', sound); if (stage) start(); };
$('calm').onclick = () => { calm = !calm; $('calm').textContent = `Less flashing: ${calm ? 'on' : 'off'}`; $('calm').setAttribute('aria-pressed', calm); stage?.settings({ reduce_flashing: calm }); };
$('cancel').onclick = () => { if (!stage) return; stopTake(); voice.pause(); clearTimeout(again); stage.send({ type: 'moment', name: 'cancel', t: performance.now() - began, reason: 'esc' }); };
