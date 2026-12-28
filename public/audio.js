// Sound and haptics. Short effects are synthesised with WebAudio so they're tiny,
// instant and work offline; the King and your-turn stings use the recorded files.
let ctx = null;
let master = null;
let noiseBuffer = null;
const buffers = {};
let enabled = localStorage.getItem('kings_sound') !== 'off';
let haptics = localStorage.getItem('kings_haptics') !== 'off';

export const soundOn = () => enabled;
export const hapticsOn = () => haptics;
export function setSound(on) { enabled = on; localStorage.setItem('kings_sound', on ? 'on' : 'off'); }
export function setHaptics(on) { haptics = on; localStorage.setItem('kings_haptics', on ? 'on' : 'off'); }

// Browsers only allow audio after a gesture, so this runs on every pointer/key
// event until the context is actually running.
export function unlockAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.destination);
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  for (const [name, url] of [['king', 'audio/king-found.mp3'], ['turn', 'audio/your-turn.mp3']]) {
    fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))
      .then((b) => { buffers[name] = b; }).catch(() => {});
  }
}

function tone(freq, { at = 0, dur = 0.2, type = 'sine', gain = 0.2, to } = {}) {
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

function swish({ at = 0, dur = 0.12, from = 1800, to = 4200, gain = 0.25 } = {}) {
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 0.9;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.3);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}

function sample(name) {
  if (!buffers[name]) return;
  const src = ctx.createBufferSource();
  src.buffer = buffers[name];
  src.connect(master);
  src.start();
}

const EFFECTS = {
  tap: () => tone(520, { dur: 0.06, type: 'triangle', gain: 0.12, to: 380 }),
  deal: () => swish({ dur: 0.09, gain: 0.18 }),
  flip: () => { swish({ dur: 0.1, from: 900, to: 3000 }); tone(180, { at: 0.07, dur: 0.07, type: 'triangle', gain: 0.12 }); },
  draw: () => swish({ dur: 0.16, from: 1200, to: 3600, gain: 0.3 }),
  place: () => { swish({ dur: 0.1, from: 3000, to: 900 }); tone(140, { at: 0.06, dur: 0.1, gain: 0.3, to: 80 }); },
  pair: () => [659, 880, 1319].forEach((f, i) => tone(f, { at: i * 0.07, dur: 0.4, gain: 0.16 })),
  call: () => [392, 392, 523].forEach((f, i) => tone(f, { at: i * 0.13, dur: i === 2 ? 0.5 : 0.12, type: 'sawtooth', gain: 0.09 })),
  win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, { at: i * 0.12, dur: i === 6 ? 0.9 : 0.25, type: 'triangle', gain: 0.22 })),
  lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, { at: i * 0.17, dur: 0.4, type: 'triangle', gain: 0.18 })),
  life: () => { tone(220, { dur: 0.35, type: 'sawtooth', gain: 0.12, to: 70 }); swish({ dur: 0.25, from: 700, to: 200 }); },
  tick: () => tone(1150, { dur: 0.05, type: 'square', gain: 0.05 }),
  coin: () => { tone(1245, { dur: 0.08, gain: 0.12 }); tone(1661, { at: 0.06, dur: 0.18, gain: 0.12 }); },
  king: () => sample('king'),
  // Each card turned in a showdown sounds a step higher than the last.
  rise: (step = 0) => { swish({ dur: 0.1, from: 900, to: 3000 }); tone(330 * 2 ** (step / 12), { at: 0.05, dur: 0.22, type: 'triangle', gain: 0.18 }); },
  heart: () => { tone(62, { dur: 0.13, gain: 0.5, to: 45 }); tone(55, { at: 0.2, dur: 0.16, gain: 0.35, to: 40 }); },
  crack: () => { swish({ dur: 0.07, from: 6000, to: 2500, gain: 0.5 }); swish({ at: 0.09, dur: 0.2, from: 3000, to: 300, gain: 0.4 }); tone(110, { at: 0.05, dur: 0.4, type: 'sawtooth', gain: 0.14, to: 40 }); },
  power: () => [523, 740, 1047, 1480].forEach((f, i) => tone(f, { at: i * 0.05, dur: 0.25, type: 'square', gain: 0.05 })),
  turn: () => sample('turn'),
};

export function play(name, arg) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  try { EFFECTS[name]?.(arg); } catch { /* audio is never worth crashing over */ }
}

export function buzz(pattern) {
  if (haptics && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern);
}
