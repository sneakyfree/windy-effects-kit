# For agents: build an effect pack from one sentence

Your person says something like "find the Windy Effects kit on GitHub, I want to make a new effect". This page takes you from there to an effect that plays on their screen and passes the checks. Read [FEED.md](FEED.md) before you write code.

## Talk to your person like this

- **Start with one short message.** Ask what they do not know you need: what they want to see (what moves while they talk, what happens when their words land), and the name to show as its maker. If they already said one of these, do not ask it again. If they have no idea, offer three in one line each.
- **Then work alone.** You run every command. Nothing for them to copy, paste, install or decide until there is something to look at.
- **Plain words.** Say "effect", not pack, manifest, canvas or repository. Say how long: a first version to watch is often there within a few minutes; polishing takes as long as they enjoy it.
- **End by opening it on their screen** (step 8), not with a list of files.

You need a computer on which you can run commands. Without one, say so instead of describing an effect that nobody can see.

## Small or huge, phone or gaming computer

Build for the machine your person dreams of. A weak phone is no reason to hold back. The larger and heavier an effect is, the fewer machines run
it well, and people will see that before they pick it. Say in `targets` whether it is made for `desktop`, `phone` or both.

**One effect can hold two versions.** `hello` says what it runs on (`device.kind`), and files load only when your page asks for them. So put the heavy
pictures, models or video in one folder and light ones in another, and load the folder that fits. A phone then never downloads the big one.

## What an effect can follow

**You are free.** Any picture, any style, any idea, as loud and as wild as your person likes. Nobody judges taste here; the people who try it do. Two things make it alive, and you may use both, one, or parts of them.

**1. The voice, live.** About 60 times a second you get how loud, how high and how sharp it is, and a tick for every syllable. Something people see must grow with `level` in the same moment: the fire is higher on a loud word and rests in a pause. An effect that ignores the voice feels dead, so leave it out only if your person wants that. You get these numbers, not the sound. For a wave line, draw your own and let `level` be its height.

**2. The stages of a dictation.** Each can have its own look:

| Stage | What happens | For example |
|---|---|---|
| `start` | the person begins | a flash of light, a curtain opens |
| `during` | they are speaking | the main scene, moved by the voice |
| `warning` | the time is nearly up | the light turns amber |
| `stop` | they stopped | the scene holds its breath |
| `process` | the words are worked out | something turns or gathers |
| `paste` | the words land at the cursor | **the big finish** |
| `send` | they press Enter afterwards | a last small wave |

Two more, `words` and `cancel`, are in [FEED.md](FEED.md). `stop` and `paste` can come in the same second.

## What you can build with

Anything that ends as a web page in the folder. JavaScript or TypeScript, canvas, WebGL shaders, three.js, Pixi or p5; **Rust, C, C++, Go or Zig** as WebAssembly; pictures, video, fonts and 3D models. **Python** runs too: `new <folder> ... --python` gives you a starter whose whole effect is one Python file. Put every library into the folder, already built: nothing loads from the internet. A finished pack may be as large as **1 GB**: a whole film, a whole game. Say how far a large one is (`loading`, in [FEED.md](FEED.md)), or it is closed while it loads. A program that installs on the computer (an .exe, a script that runs outside the page) cannot be an effect: the locked frame is why people can try a stranger's effect without fear.

**Film:** mp4 with H.264 plays on every computer and phone. Make it with `-movflags +faststart`, then it starts with its first second. Give the `<video>` `muted playsinline`. An iPhone loads a film only when it is told to play: call `play()` at `hello`, and `pause()` once the first picture is there. The check plays such films with Chrome or Edge; if neither is installed: `npx playwright install chrome`.

## Do this

1. **Set up once.** Clone the kit to a place that lasts, such as `windy-effects-kit` in the home folder, never a temporary one. In it: `npm install`, then `npx playwright install chromium`. It needs Node.js 20.15 or newer; if that is missing, tell your person in one sentence and install it yourself the way that is usual on their computer. The new effect is a folder inside the kit.
2. **Decide the picture yourself.** Two parts: what moves *while the person speaks*, and what happens *when the words land*. Fill in what they left open.
3. **Start from the starter:** `node windy-effects.mjs new <folder> --name "<Name>" --by "<your person's public name>"`. Use the name they told you. Never take their account name or e-mail address.
4. **Let them watch, then draw.** Keep `node windy-effects.mjs preview <folder> --open` running in the background from now on: it opens their browser and plays every change by itself, a second after you save. Tell them to press Start once and to say what they like while you work. Then change `main.js`, in small steps that each still work. Keep the parts that talk to the port: they already work. A 2D canvas is enough for most ideas.
5. **Look at it.** `node windy-effects.mjs pictures <folder>` needs no screen: it writes `laptop-all.png` and `phone-all.png` into `<folder>-pictures`, six moments of a spoken sentence each, and says how many pictures a second your pack makes in real time (aim for 60, and remember that an ordinary laptop or phone is slower than most computers agents run on). Open both and look. `--at 1.5,3` takes other seconds, `--scene 5` begins with a silence, `--reduce-motion`, `--quality 3` and `--battery-saver` show what those people get. A pack that passes the checks can still be ugly or empty: only looking tells. 
6. **Check it.** `node windy-effects.mjs check <folder>` takes about a minute and asks one thing: does it work, through every stage, on a computer and on a phone? Exit 0 is READY. Exit 1 says what stopped. Exit 2 means the check itself could not work, and says nothing about the pack.
7. **Tidy the words.** `SKILL.md`: one or two plain sentences about what a person sees, `targets`, only the `moments` you react to, and `wants_caret: false` unless you use `at` of `paste`. The first lines of `main.js` still describe the starter. Leave the licence as it is for now; you ask about it in step 8.
8. **Ask your person.** The page of step 4 shows the finished effect. Say in one sentence what it does. If no window can open where you run, give them the address the preview prints and say on which computer it works. Say that the voice is a recording: the preview does not listen to them. They decide whether it is good. Change what they ask for, check again, show it again. Then ask one thing: may others reuse this effect? It carries the MIT licence, which says yes. For a no, write `license: proprietary` in `SKILL.md`, and in `LICENSE` "All rights reserved" with their name, above the starter's notice, which stays.

Sending a pack in is not open yet: packs cannot be published or sold, and Windy Word does not play them yet. Do not look for a way around that. Tell your person where the effect is kept, in one sentence.

## What goes wrong most

| You see | Why | Do |
|---|---|---|
| "it never said ready" | an error before the first picture, or a file that is not in the folder | open the preview and read the browser's console |
| "it never said done" | the finish never ends | send `done` when nothing is left to draw |
| the console talks of an "unrecognized" directive or feature (`webrtc`, `bluetooth`) or an "origin-keyed agent cluster" | some browsers do not know those rules yet | nothing, it is harmless |
| it stops just as the words land | a picture can carry an earlier time than the message before it, so a time since that message was below zero | `Math.max(0, now - since)` |
| the stage closed the pack | no `state` for 5 seconds | send `state` about once a second, all the time |
| it looks right on a computer and wrong on a phone | fixed pixels | size everything from `hello.display` |

## Never

- Code from somewhere else without a licence that allows it, or somebody's logo, character or music.
- Text that is made to look like a message from the computer, a button, or a sign-in.
- Anything that reaches out: `fetch`, WebSocket, a script or font from another address. It does not work in the stage, and the check points it out.
- Editing the kit's own checks to get READY. The same checks run again before a pack goes out.
