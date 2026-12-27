// Visual effects: particles, card flights, banners and the King showcase.
import { makeCard, setCard, KING_ART } from './cards.js';

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- particles
const canvas = document.getElementById('fx');
const g = canvas.getContext('2d');
let parts = [];
let raf = 0;

function sizeCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', sizeCanvas);
sizeCanvas();

let last = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  g.clearRect(0, 0, innerWidth, innerHeight);
  parts = parts.filter((p) => p.life > 0 && p.y < innerHeight + 40);
  for (const p of parts) {
    p.life -= dt;
    p.vy += p.gravity * dt;
    p.vx *= 1 - p.drag * dt;
    p.x += p.vx * dt + (p.sway ? Math.sin(p.life * 5) * 0.6 : 0);
    p.y += p.vy * dt;
    p.spin += p.vspin * dt;
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
    g.translate(p.x, p.y);
    g.rotate(p.spin);
    g.fillStyle = p.color;
    if (p.shape === 'spark') {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const r = i % 2 ? p.size * 0.25 : p.size;
        g.lineTo(Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r);
      }
      g.fill();
    } else {
      g.scale(1, Math.abs(Math.cos(p.spin * 2)) + 0.15);
      g.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
    }
    g.restore();
  }
  if (parts.length) raf = requestAnimationFrame(frame);
  else { raf = 0; g.clearRect(0, 0, innerWidth, innerHeight); }
}
function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }

const GOLD = ['#fff3c4', '#ffd66e', '#e8ab30', '#ffffff'];

export function burst(x, y, { count = 26, colors = GOLD, speed = 260 } = {}) {
  if (reducedMotion()) return;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.9);
    parts.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, gravity: 320, drag: 2.2,
      life: 0.5 + Math.random() * 0.6, size: 3 + Math.random() * 6, spin: a, vspin: 4,
      color: colors[i % colors.length], shape: 'spark',
    });
  }
  kick();
}

export function confetti(count = 160) {
  if (reducedMotion()) return;
  const colors = [...GOLD, '#d92b4b', '#4267d9', '#2bb37f'];
  for (let i = 0; i < count; i++) {
    parts.push({
      x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.6,
      vx: (Math.random() - 0.5) * 80, vy: 90 + Math.random() * 140, gravity: 40, drag: 0.4,
      life: 6, size: 7 + Math.random() * 7, spin: Math.random() * 6, vspin: (Math.random() - 0.5) * 8,
      color: colors[i % colors.length], shape: 'paper', sway: true,
    });
  }
  kick();
}

export function burstAt(el, opts) {
  const r = el.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height / 2, opts);
}

// ---------------------------------------------------------------- card flights
const layer = document.getElementById('flights');

/**
 * Fly a ghost card from one rect to another, arcing and optionally flipping.
 * `card` null shows the back; `flipTo` turns it over mid-flight.
 */
export async function flyCard({ from, to, card = null, flipTo, duration = 420, delay = 0, lift = 1 }) {
  if (!from || !to || !duration || reducedMotion()) return;
  const el = makeCard('ghost');
  setCard(el, card);
  Object.assign(el.style, { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px` });
  el.style.visibility = 'hidden';
  layer.appendChild(el);
  if (delay) await sleep(delay);
  el.style.visibility = '';

  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const s = from.width / to.width;
  const arc = Math.min(70, Math.hypot(dx, dy) * 0.18) * lift;
  const tilt = Math.max(-14, Math.min(14, -dx / 14));
  const anim = el.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0deg)` },
    { transform: `translate(${dx / 2}px, ${dy / 2 - arc}px) scale(${(s + 1) / 2 * (1 + 0.12 * lift)}) rotate(${tilt}deg)`, offset: 0.5 },
    { transform: 'translate(0, 0) scale(1) rotate(0deg)' },
  ], { duration, easing: 'cubic-bezier(.4,.05,.25,1)', fill: 'both' });
  if (flipTo !== undefined) setTimeout(() => setCard(el, flipTo), duration * 0.3);
  // A hidden tab never finishes animations, so don't wait on one forever.
  await Promise.race([anim.finished.catch(() => {}), sleep(duration + 250)]);
  el.remove();
}

export function clearFlights() { layer.replaceChildren(); }

// ---------------------------------------------------------------- banner
const banner = document.getElementById('banner');
let bannerTimer = 0;

export function announce(title, sub = '', tone = 'gold', duration = 1700) {
  banner.className = `banner ${tone}`;
  banner.innerHTML = '<div class="banner-inner"><strong></strong><span></span></div>';
  banner.querySelector('strong').textContent = title;
  banner.querySelector('span').textContent = sub;
  banner.style.setProperty('--dur', `${duration}ms`);
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.add('hidden'), duration);
}
export function clearBanner() { clearTimeout(bannerTimer); banner.classList.add('hidden'); }

// ---------------------------------------------------------------- King showcase
export function showKing(suit, title) {
  if (reducedMotion()) return;
  document.querySelector('.king-show')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'king-show';
  wrap.innerHTML = `<div class="rays"></div><img src="${KING_ART[suit]}" alt=""><strong></strong>`;
  wrap.querySelector('strong').textContent = title;
  document.body.appendChild(wrap);
  setTimeout(() => burst(innerWidth / 2, innerHeight / 2, { count: 60, speed: 480 }), 260);
  setTimeout(() => wrap.remove(), 1700);
}
