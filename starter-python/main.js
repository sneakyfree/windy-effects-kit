// Starts Python and hands it the page. Your effect is in effect.py; this file can stay as it is.
import { loadMicroPython } from './micropython.mjs';
const python = await loadMicroPython({ url: new URL('./micropython.wasm', import.meta.url).href });
python.runPython(await (await fetch('effect.py')).text());
