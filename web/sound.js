// Synthesized sound effects (Web Audio, no audio files). A click or key press creates the
// AudioContext, which browsers require before any sound can play.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('chess-sound') === '0'; } catch (e) { /* default: on */ }

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

let noiseBuf = null;
function noise(c) {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// A wooden "tock": a short filtered noise burst plus a quick falling thump.
function thock(c, at, { gain = 0.5, freq = 190, bright = 1800, len = 0.09 } = {}) {
  const src = c.createBufferSource(); src.buffer = noise(c);
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = bright; bp.Q.value = 0.9;
  const g = c.createGain();
  g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.001, at + len);
  src.connect(bp).connect(g).connect(c.destination);
  src.start(at); src.stop(at + len + 0.02);
  const o = c.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.6, at); o.frequency.exponentialRampToValueAtTime(freq, at + 0.05);
  const og = c.createGain();
  og.gain.setValueAtTime(gain * 0.9, at); og.gain.exponentialRampToValueAtTime(0.001, at + len + 0.04);
  o.connect(og).connect(c.destination);
  o.start(at); o.stop(at + len + 0.06);
}

function tone(c, at, freq, { len = 0.25, gain = 0.18, type = 'sine' } = {}) {
  const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(c.destination);
  o.start(at); o.stop(at + len + 0.02);
}

const SOUNDS = {
  move: (c, t) => thock(c, t),
  capture: (c, t) => { thock(c, t, { gain: 0.8, freq: 140, bright: 1200, len: 0.14 }); thock(c, t + 0.045, { gain: 0.4, freq: 220 }); },
  castle: (c, t) => { thock(c, t); thock(c, t + 0.13, { freq: 230 }); },
  check: (c, t) => { thock(c, t); tone(c, t + 0.05, 880, { len: 0.35, gain: 0.14 }); },
  promote: (c, t) => { thock(c, t); [523, 659, 784, 1047].forEach((f, i) => tone(c, t + 0.06 + i * 0.07, f, { len: 0.22, gain: 0.12 })); },
  win: (c, t) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.12, f, { len: 0.5, gain: 0.15, type: 'triangle' })); },
  lose: (c, t) => { [392, 349, 311, 262].forEach((f, i) => tone(c, t + i * 0.18, f, { len: 0.55, gain: 0.15, type: 'triangle' })); },
  draw: (c, t) => { tone(c, t, 440, { len: 0.5, gain: 0.14 }); tone(c, t + 0.2, 440, { len: 0.6, gain: 0.12 }); },
  illegal: (c, t) => tone(c, t, 150, { len: 0.12, gain: 0.12, type: 'square' }),
};

// Recorded clips in ./sounds, one per cue (several cues can share a file). A cue whose clip
// is missing or still loading falls back to the synthesized version above.
const FILES = {
  move: 'move-self', capture: 'capture', castle: 'castle', check: 'move-check', promote: 'promote',
  win: 'game-end', lose: 'game-end', draw: 'game-end', start: 'game-start',
};
const EXT = ['mp3', 'webm', 'ogg', 'wav'];
const clips = new Map();   // file name -> AudioBuffer, or null if there is no such file
let loading = false;

async function loadClips(c) {
  if (loading) return;
  loading = true;
  for (const file of new Set(Object.values(FILES))) {
    for (const ext of EXT) {
      try {
        const res = await fetch(`sounds/${file}.${ext}`);
        if (!res.ok) continue;
        clips.set(file, await c.decodeAudioData(await res.arrayBuffer()));
        break;
      } catch (e) { /* try the next format */ }
    }
  }
}

export function play(name) {
  if (muted) return;
  try {
    const c = audio();
    if (!c) return;
    loadClips(c);
    // the new-game chime only plays once the page has been clicked (before that it would fire late)
    if (name === 'start' && c.state !== 'running') return;
    const clip = clips.get(FILES[name]);
    if (clip) {
      const src = c.createBufferSource(); src.buffer = clip;
      src.connect(c.destination); src.start(c.currentTime + 0.005);
    } else if (SOUNDS[name]) SOUNDS[name](c, c.currentTime + 0.005);
  } catch (e) { /* sound is optional */ }
}

export function isMuted() { return muted; }
export function setMuted(m) {
  muted = !!m;
  try { localStorage.setItem('chess-sound', muted ? '0' : '1'); } catch (e) { /* ignore */ }
}

// Browsers only allow audio after a gesture: the first click or key press anywhere wakes it up.
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, () => { if (!muted) { const c = audio(); if (c) loadClips(c); } }, { once: true, capture: true });
