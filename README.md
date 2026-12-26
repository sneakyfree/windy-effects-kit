# Windy Effects kit

An **effect pack** is a small web page that moves with a person's voice. While they dictate, it draws: fire, rain, stars, whatever you like. When their words land, it plays a finish. Packs play at [windyword.ai/effects](https://windyword.ai/effects/).

This kit has a pack that already works, a preview, and the checks every pack must pass.

**You have an agent?** Say: "Find the Windy Effects kit on GitHub, I want to make a new effect." It needs nothing else.

**You are the agent?** Clone this repository, read [AGENTS.md](AGENTS.md) and do what it says. Your person should not have to copy, paste or type a command.

## Make one yourself

You need [Node.js](https://nodejs.org) 20.12 or newer.

```
npm install
npx playwright install chromium

node windy-effects.mjs new my-pack --name "North Wind" --by "Your Name"
node windy-effects.mjs preview my-pack
node windy-effects.mjs check my-pack
```

`new` copies the starter. `preview` shows it in your browser, moved by a recorded voice. Change `my-pack/main.js` and look: the page plays the new version by itself. `check` takes about a minute and says READY, or what stopped. A browser window as narrow as a phone gets the phone's version.

## The scaffold

This is all there is. What you make with it is yours, as wild as you like.

- **It works from its own folder.** No network, no storage, no camera, no microphone. The stage locks all of that.
- **It never hears the voice.** It gets five numbers about it, about 60 times a second: how loud, how high, how sharp, and when a syllable starts.
- **It is yours.** Put your licence into `LICENSE`. The starter is MIT: keep its notice if you keep its code.

What the pack gets and sends, message by message: [FEED.md](FEED.md).

## Building an editor or a page of your own

- [`web-stage/public/from-files.js`](web-stage/public/from-files.js) plays an effect straight from files your page has in its hands, in the browser alone: no server, no Node. Its first lines show how. It needs `stage.js` and `boot.js` beside it. The page that uses it must carry the rule `frame-src 'none'`; [`files.html`](web-stage/public/files.html) is such a page, small and ready. It is for the preview of a person's own work: made at their word, by them or by the helper that works for them, and shown to nobody but them. An effect to remix, files somebody sent, and code taken from a web page, a link, a letter or a chat are not own work and play from their own address. Where the files came from decides, also after a copy, a new name or a rewrite; in doubt it is not own work.
- [`web-stage/public/check-files.js`](web-stage/public/check-files.js) says whether such an effect works, in the same page and of the same files, in plain sentences with the file and the line. Your helper reads them and puts the effect right; your person can read them too. `quick: true` takes about ten seconds, for after every change; the whole check takes about half a minute, on a phone almost a minute. `files.html` has a button for it. It does not replace `check` before an effect goes out.
- [`starters.json`](starters.json) holds both starters, JavaScript and Python, as one list of files. Fill in the four marks it names.

## Sending a pack in

This is not open yet: packs cannot be published or sold. The contract in `contracts/vendor` already knows prices and tips, but those doors are closed. The numbers in it (prices, shares, refund days) are defaults of a file format, not an offer. When sending in opens, windyword.ai/effects says so and this page explains how. Until then you can make packs, preview them and check them.

## Licence

MIT, see [LICENSE](LICENSE). The recorded voice is in the public domain, see `web-stage/public/voice/NORTH-WIND.txt`.
