# The whole effect, in Python: bars that rise with the voice, and a burst when the words land.
# This is MicroPython inside the browser: `js` is the page. FEED.md says what comes in and what goes out.
import js, math, random

canvas = js.document.getElementById('stage')
g = canvas.getContext('2d')
port = js.window.windyEffect.port

W, H = 800, 600          # the person's screen, told by hello
height, color = 1.0, ''  # what the person may have chosen
level = 0.0              # how loud the voice is right now, 0 to 1
shown = 0.0              # what the bars show: the voice, followed quickly
sparks = []              # [x, y, speed across, speed down, life]
finishing = said_ready = said_done = False
frames, since = 0, 0

def say(kind, more=''):
    port.postMessage(js.JSON.parse('{"type":"%s"%s}' % (kind, more)))

def choose(settings):
    global height, color
    height = (getattr(settings, 'height', None) or 100) / 100
    color = getattr(settings, 'color', None) or ''

def heard(message):
    global W, H, level, finishing, said_done
    m = message.data
    if m.type == 'hello' or m.type == 'device':
        W, H = m.display.w, m.display.h
        canvas.width, canvas.height = W, H
    if m.type == 'hello' or m.type == 'settings':
        choose(m.settings)
    if m.type == 'voice':
        level = m.level
    elif m.type == 'moment' and m.name == 'start':
        finishing = said_done = False
    elif m.type == 'moment' and m.name in ('paste', 'cancel'):
        level, finishing = 0.0, True
        if m.name == 'paste':
            for _ in range(80):
                a, v = random.random() * 6.283, 100 + random.random() * 500
                sparks.append([W / 2, H / 2, math.cos(a) * v, math.sin(a) * v, 1.0])

def draw(now):
    global shown, frames, since, said_ready, said_done
    shown += (level - shown) * 0.3
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'hsl(%d, 100%%, 60%%)' % (now / 20 % 360) if color == 'rainbow' else color or '#ffb020'
    for i in range(24):
        up = H * 0.4 * height * shown * (0.4 + 0.6 * abs(math.sin(i + now / 200)))
        g.fillRect(i * W / 24 + 2, H - up, W / 24 - 4, up)
    for s in sparks:
        s[0] += s[2] / 60; s[1] += s[3] / 60; s[4] -= 1 / 60
        g.fillRect(s[0], s[1], 6, 6)
    sparks[:] = [s for s in sparks if s[4] > 0]
    frames += 1
    if not said_ready:
        said_ready, since = True, now
        say('ready')
    if now - since >= 1000:
        say('state', ',"fps":%d' % round(frames * 1000 / (now - since)))
        since, frames = now, 0
    if finishing and not said_done and not sparks and shown < 0.02:
        said_done = True
        say('done')
    js.window.requestAnimationFrame(draw)

port.onmessage = heard
js.window.requestAnimationFrame(draw)
