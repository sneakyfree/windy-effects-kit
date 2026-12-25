# For agents: build an effect pack from one sentence

Your person says something like "build me an effect pack with a thunderstorm". This page takes you from there to a pack that passes the checks. Read [FEED.md](FEED.md) before you write code.

## Do this

1. **Set up once**, in this folder: `npm install`, then `npx playwright install chromium`. Node.js 20.12 or newer.
2. **Decide the picture yourself.** Two parts: what moves *while the person speaks*, and what happens *when the words land*. Ask your person only if their sentence leaves you no idea at all.
3. **Start from the starter:** `node windy-effects.mjs new <folder> --name "<Name>" --by "<your person's public name>"`. Ask which name they want in public. Never use their account name or e-mail address on your own.
4. **Draw.** Change `main.js`. Keep the parts that talk to the port: they already work. A 2D canvas is enough; WebGL is allowed.
5. **Look at it.** `node windy-effects.mjs pictures <folder>` needs no screen: it writes `laptop-all.png` and `phone-all.png` into `<folder>-pictures`, six moments of a spoken sentence each, and says how many pictures a second your pack makes in real time (aim for 60, and remember that an ordinary laptop or phone is slower than most computers agents run on). Open both and look. `--at 1.5,3` takes other seconds, `--scene 5` begins with a silence, `--bright` shows it with "less flashing" off, `--reduce-motion`, `--quality 3` and `--battery-saver` show what those people get. A pack that passes the checks can still be ugly or empty: only looking tells. For your person: `node windy-effects.mjs preview <folder>` prints an address where it moves with a voice.
6. **Check it, early and often.** Moving texture and big finishes are what fails, so check the first version that looks right, not the last. `node windy-effects.mjs check <folder> --only laptop-reduced` is the strictest quarter of the check. The whole check, without `--only`, takes 3 to 6 minutes, and 10 for a heavy pack or a busy computer: give it that time. Exit 0 is READY. Exit 1 says what to mend. Exit 2 means the check itself could not work, and says nothing about the pack.
7. **Tidy the words.** `SKILL.md`: one or two plain sentences about what a person sees, `targets`, only the `moments` you react to, and `wants_caret: false` unless you use `at` of `paste`. The first lines of `main.js` still describe the starter. `LICENSE`: ask your person whether others may reuse the pack.
8. **Show your person** the preview and say in one sentence what it does. They decide whether it is good.

Sending a pack in is not open yet: packs cannot be published or sold. Do not look for a way around that. Tell your person the pack is ready, and where the folder is.

## What goes wrong most

| You see | Why | Do |
|---|---|---|
| "5 flashes in the worst second, 3 allowed" | read the line `where:` under it. While talking: a large area follows every syllable, or fine glitter covers much of the screen. After "start" or "cancel": the old finish was cut off. After "paste": too much is bright at once, or a swarm crosses the same places | follow the voice slowly, up in 0.1 s, down in 0.6 s (`step` in the starter); less contrast in moving texture; fade over a second; smaller cores, faint halos, paths that do not cross, a finish spread over a second |
| over the limit only in `-reduced` | `settings.reduce_flashing` is not used | draw softer, no brightening of the whole screen |
| "it never said ready" | an error before the first picture, or a file that is not in the folder | open the preview and read the browser's console |
| "it never said done" | the finish takes longer than 6 seconds, or never ends | send `done` when nothing is left to draw |
| the console talks of an "unrecognized" directive or feature (`webrtc`, `bluetooth`) or an "origin-keyed agent cluster" | some browsers do not know those rules yet | nothing, it is harmless |
| the stage closed the pack | no `state` for 2 seconds | send `state` about once a second, all the time |
| it looks right on a computer and wrong on a phone | fixed pixels | size everything from `hello.display` |

## Never

- Code from somewhere else without a licence that allows it, or somebody's logo, character or music.
- Text that is made to look like a message from the computer, a button, or a sign-in.
- Anything that reaches out: `fetch`, WebSocket, a script or font from another address. It does not work in the stage, and the check points it out.
- Editing the kit's own checks to get READY. The same checks run again before a pack goes out.
