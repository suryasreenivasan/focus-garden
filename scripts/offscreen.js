// Focus sound engine. Runs in an offscreen document (created by background.js) so sound keeps
// playing when the popup is closed. All presets are synthesized here; nothing is fetched.
import { listTracks } from '../lib/tracks.js';

let ctx = null;
let master = null; // overall volume
let current = null; // { id, stop() }
let volume = 0.6;

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
  }
  return ctx;
}

// ---------- building blocks ----------

const noiseCache = {};
/** A few seconds of white / pink / brown noise, looped. */
function noise(color) {
  if (noiseCache[color]) return noiseCache[color];
  const len = ctx.sampleRate * 6;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'white') d[i] = w * 0.5;
      else if (color === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      else {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    }
    // Cross-fade the ends so the loop point is inaudible.
    const fade = Math.floor(ctx.sampleRate * 0.25);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i] * t + d[len - fade + i] * (1 - t);
    }
  }
  noiseCache[color] = { buf, len };
  return noiseCache[color];
}

function noiseSource(color, out) {
  const { buf, len } = noise(color);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = 0.25;
  src.loopEnd = (len / ctx.sampleRate);
  src.connect(out);
  src.start(0, Math.random() * 4);
  return src;
}

function filter(type, freq, q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function gain(v) {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

/** Chain nodes left to right and return [first, last]. */
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return [nodes[0], nodes[nodes.length - 1]];
}

/** A soft room: two feedback delays, enough to make chimes and birds feel less dry. */
function softSpace(out, wet = 0.3) {
  const input = gain(1);
  const dry = gain(1);
  input.connect(dry).connect(out);
  [[0.23, 0.42], [0.37, 0.35]].forEach(([time, fb], i) => {
    const d = ctx.createDelay(1);
    d.delayTime.value = time;
    const g = gain(fb);
    const lp = filter('lowpass', 2600);
    const pan = new StereoPannerNode(ctx, { pan: i ? 0.5 : -0.5 });
    input.connect(d);
    d.connect(lp).connect(g).connect(d);
    g.connect(pan);
    const w = gain(wet);
    pan.connect(w).connect(out);
  });
  return input;
}

/** Calls fn(time) at random intervals, scheduling a little ahead of the audio clock. */
function every(minS, maxS, fn) {
  let next = ctx.currentTime + 0.3;
  const timer = setInterval(() => {
    while (next < ctx.currentTime + 0.6) {
      fn(next);
      next += minS + Math.random() * (maxS - minS);
    }
  }, 150);
  return () => clearInterval(timer);
}

/** Slowly move an AudioParam between lo and hi, forever (like breathing). */
function drift(param, lo, hi, minS, maxS) {
  return every(minS, maxS, (t) => {
    param.setTargetAtTime(lo + Math.random() * (hi - lo), t, (minS + maxS) / 5);
  });
}

// ---------- presets ----------

const PRESETS = {
  rain(out) {
    const stops = [];
    const srcs = [];
    // steady rainfall
    const [a, aEnd] = chain(filter('highpass', 500), filter('lowpass', 7000), gain(0.55));
    aEnd.connect(out);
    srcs.push(noiseSource('pink', a));
    // low rumble of rain on a roof
    const [b, bEnd] = chain(filter('lowpass', 380), gain(0.5));
    bEnd.connect(out);
    srcs.push(noiseSource('brown', b));
    const swell = gain(1);
    aEnd.disconnect(); aEnd.connect(swell).connect(out);
    stops.push(drift(swell.gain, 0.75, 1.15, 4, 9));
    // individual drops on leaves and the window
    const drops = gain(0.5);
    drops.connect(out);
    const { buf } = noise('white');
    stops.push(every(0.03, 0.22, (t) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      const bp = filter('bandpass', 2500 + Math.random() * 5000, 3 + Math.random() * 6);
      const g = gain(0);
      const pan = new StereoPannerNode(ctx, { pan: Math.random() * 1.6 - 0.8 });
      s.connect(bp).connect(g).connect(pan).connect(drops);
      const peak = 0.15 + Math.random() * 0.5;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05 + Math.random() * 0.08);
      s.start(t, Math.random() * 5, 0.2);
    }));
    return () => { stops.forEach((s) => s()); srcs.forEach((s) => s.stop()); };
  },

  ocean(out) {
    const stops = [];
    const srcs = [];
    // Two layers of surf, each rising and falling like a wave washing in and out.
    [[-0.5, 0], [0.5, 4.5]].forEach(([p, offset]) => {
      const lp = filter('lowpass', 500);
      const g = gain(0.1);
      const pan = new StereoPannerNode(ctx, { pan: p });
      lp.connect(g).connect(pan).connect(out);
      srcs.push(noiseSource('pink', lp));
      let t0 = ctx.currentTime + offset;
      const timer = setInterval(() => {
        while (t0 < ctx.currentTime + 1) {
          const len = 7 + Math.random() * 4;
          g.gain.setTargetAtTime(0.9, t0, len * 0.18); // wave builds
          lp.frequency.setTargetAtTime(1400 + Math.random() * 800, t0, len * 0.2);
          g.gain.setTargetAtTime(0.12, t0 + len * 0.45, len * 0.2); // washes back
          lp.frequency.setTargetAtTime(380, t0 + len * 0.45, len * 0.25);
          t0 += len;
        }
      }, 300);
      stops.push(() => clearInterval(timer));
    });
    const [deep, deepEnd] = chain(filter('lowpass', 160), gain(0.5));
    deepEnd.connect(out);
    srcs.push(noiseSource('brown', deep));
    return () => { stops.forEach((s) => s()); srcs.forEach((s) => s.stop()); };
  },

  forest(out) {
    const stops = [];
    const srcs = [];
    // gentle wind in the leaves
    const lp = filter('lowpass', 700);
    const wind = gain(0.25);
    lp.connect(wind).connect(out);
    srcs.push(noiseSource('pink', lp));
    stops.push(drift(wind.gain, 0.12, 0.38, 3, 7));
    stops.push(drift(lp.frequency, 450, 1100, 3, 7));
    // birds: short whistled phrases from different spots in the trees
    const space = softSpace(out, 0.35);
    const birds = [
      { base: 2600, notes: 3, step: 0.11, sweep: 900 },
      { base: 3400, notes: 5, step: 0.07, sweep: -700 },
      { base: 1900, notes: 2, step: 0.28, sweep: 400 },
    ];
    stops.push(every(1.2, 4.5, (t) => {
      const b = birds[Math.floor(Math.random() * birds.length)];
      const pan = new StereoPannerNode(ctx, { pan: Math.random() * 1.8 - 0.9 });
      const vol = gain(0.05 + Math.random() * 0.07);
      pan.connect(vol).connect(space);
      const base = b.base * (0.9 + Math.random() * 0.2);
      for (let i = 0; i < b.notes; i++) {
        const s = t + i * b.step * (0.8 + Math.random() * 0.4);
        const o = ctx.createOscillator();
        const g = gain(0);
        o.type = 'sine';
        o.frequency.setValueAtTime(base, s);
        o.frequency.exponentialRampToValueAtTime(Math.max(300, base + b.sweep * (0.6 + Math.random() * 0.6)), s + b.step * 0.8);
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(1, s + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, s + b.step * 0.9);
        o.connect(g).connect(pan);
        o.start(s);
        o.stop(s + b.step);
      }
    }));
    return () => { stops.forEach((s) => s()); srcs.forEach((s) => s.stop()); };
  },

  musicbox(out) {
    // A slow, gentle tune on a pentatonic scale over soft pad chords. Different every time.
    const stops = [];
    const space = softSpace(out, 0.45);
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19];
    const chords = [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]];
    const root = 523.25; // C5
    const hz = (semi) => root * 2 ** (semi / 12);
    const pad = gain(0.05);
    pad.connect(filter('lowpass', 900)).connect(out);
    let chordIndex = 0;
    let pos = 2;
    stops.push(every(8, 8, (t) => {
      const chord = chords[chordIndex++ % chords.length];
      chord.forEach((semi) => {
        const o = ctx.createOscillator();
        const g = gain(0);
        o.type = 'triangle';
        o.frequency.value = hz(semi - 24);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.6, t + 2.5);
        g.gain.setTargetAtTime(0, t + 6.5, 1);
        o.connect(g).connect(pad);
        o.start(t);
        o.stop(t + 11);
      });
    }));
    stops.push(every(0.45, 1.3, (t) => {
      if (Math.random() < 0.18) return; // little rests
      pos = Math.max(0, Math.min(scale.length - 1, pos + Math.round(Math.random() * 4 - 2)));
      const f = hz(scale[pos]);
      [1, 2.01, 3.98].forEach((mult, i) => {
        const o = ctx.createOscillator();
        const g = gain(0);
        o.type = 'sine';
        o.frequency.value = f * mult;
        const peak = [0.16, 0.05, 0.018][i];
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4 - i * 0.6);
        o.connect(g).connect(space);
        o.start(t);
        o.stop(t + 2.5);
      });
    }));
    return () => stops.forEach((s) => s());
  },

  fire(out) {
    const stops = [];
    const srcs = [];
    // the low roar of the fire
    const [a, aEnd] = chain(filter('lowpass', 520), gain(0.7));
    aEnd.connect(out);
    srcs.push(noiseSource('brown', a));
    const glow = filter('bandpass', 900, 0.6);
    const glowG = gain(0.08);
    glow.connect(glowG).connect(out);
    srcs.push(noiseSource('pink', glow));
    stops.push(drift(glowG.gain, 0.04, 0.14, 0.4, 1.5));
    // crackles and pops
    const { buf } = noise('white');
    stops.push(every(0.05, 0.6, (t) => {
      const n = Math.random() < 0.25 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const s = t + i * (0.01 + Math.random() * 0.03);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const bp = filter('bandpass', 1500 + Math.random() * 3500, 1.5);
        const g = gain(0);
        const pan = new StereoPannerNode(ctx, { pan: Math.random() - 0.5 });
        src.connect(bp).connect(g).connect(pan).connect(out);
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(0.3 + Math.random() * 0.7, s + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, s + 0.015 + Math.random() * 0.04);
        src.start(s, Math.random() * 5, 0.08);
      }
    }));
    return () => { stops.forEach((s) => s()); srcs.forEach((s) => s.stop()); };
  },

  hum(out) {
    // Warm brown noise: the classic "help me concentrate" sound.
    const lp = filter('lowpass', 420);
    const g = gain(0.9);
    lp.connect(g).connect(out);
    const src = noiseSource('brown', lp);
    const stop = drift(lp.frequency, 340, 520, 6, 12);
    return () => { stop(); src.stop(); };
  },
};

// ---------- the user's own music ----------

let player = null;

async function playMine() {
  const tracks = await listTracks(true);
  if (!tracks.length) throw new Error('Add some music files first.');
  // Shuffle, then loop through the list.
  const order = tracks.sort(() => Math.random() - 0.5);
  let i = 0;
  let url = null;
  player = new Audio();
  player.volume = volume;
  const next = () => {
    if (url) URL.revokeObjectURL(url);
    const t = order[i++ % order.length];
    url = URL.createObjectURL(t.blob);
    player.src = url;
    player.play().catch(() => {});
  };
  player.addEventListener('ended', next);
  player.addEventListener('error', () => setTimeout(next, 500));
  next();
  const p = player;
  return () => {
    p.pause();
    p.removeAttribute('src');
    if (url) URL.revokeObjectURL(url);
    if (player === p) player = null;
  };
}

// ---------- control ----------

async function play(id) {
  if (current?.id === id) return;
  await stop();
  if (id === 'mine') {
    current = { id, stop: await playMine() };
    return;
  }
  const make = PRESETS[id];
  if (!make) throw new Error('Unknown sound.');
  audio();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {}); // don't wait: it may only resume later
  const bus = gain(1);
  bus.connect(master);
  const stopPreset = make(bus);
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
  master.gain.linearRampToValueAtTime(volume * 0.9, ctx.currentTime + 2.5); // fade in
  current = {
    id,
    stop: () => {
      stopPreset();
      setTimeout(() => bus.disconnect(), 100);
    },
  };
}

async function stop() {
  if (!current) return;
  const c = current;
  current = null;
  if (c.id === 'mine' || !ctx) {
    c.stop();
    return;
  }
  // fade out, then tear down
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
  master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
  await new Promise((r) => setTimeout(r, 850));
  c.stop();
}

function setVolume(v) {
  volume = Math.min(1, Math.max(0, Number(v) || 0));
  if (player) player.volume = volume;
  if (ctx && current && current.id !== 'mine') master.gain.setTargetAtTime(volume * 0.9, ctx.currentTime, 0.1);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return false;
  (async () => {
    if (msg.volume !== undefined) setVolume(msg.volume);
    if (msg.type === 'osPlay') await play(msg.sound);
    else if (msg.type === 'osStop') await stop();
    return { playing: current?.id || null };
  })()
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true;
});
