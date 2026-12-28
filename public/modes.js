// Ways to play: the rule variants, the Daily Deal and the climb up the court.
import { mulberry32 } from './rules.js';

export const MODES = {
  classic: { name: 'Classic', blurb: 'Four crowns, the full game.', lives: 4 },
  blitz: { name: 'Blitz', blurb: 'Two crowns, six cards, a fast clock.', lives: 2, layout: 'rows3', timer: 15 },
  chaos: { name: 'Royal Chaos', blurb: 'Discard a drawn Jack to spy, a Queen to steal.', lives: 4, chaos: true },
};
export const modeOf = (id) => MODES[id] || MODES.classic;

// ---------------------------------------------------------------- Daily Deal
export const DAILY_ROUNDS = 3;
const FIRST_DAILY = '2026-12-27';
const KEY = 'kings_daily';

export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
const dayNumber = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400e3);
export const dailyNumber = (date) => dayNumber(date) - dayNumber(FIRST_DAILY) + 1;

export function seedFor(...parts) {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 2147483646) + 1;
}
export const rngFor = (...parts) => mulberry32(seedFor(...parts));

export function dailyResults() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export function saveDailyResult(date, result) {
  const all = dailyResults();
  if (all[date]) return; // one try a day
  all[date] = result;
  const keep = Object.keys(all).sort().slice(-60);
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((d) => [d, all[d]])))); } catch { /* storage unavailable */ }
}

// Consecutive days finished, counting back from today (or yesterday, so the streak
// doesn't look lost before you've had a chance to play).
export function dailyStreak(date = today()) {
  const done = new Set(Object.entries(dailyResults()).filter(([, r]) => !r.forfeit).map(([d]) => dayNumber(d)));
  let day = dayNumber(date);
  if (!done.has(day)) day--;
  let n = 0;
  while (done.has(day)) { n++; day--; }
  return n;
}

export function shareText(date, result, url) {
  const place = ['1st', '2nd', '3rd', '4th'][result.place - 1] || `${result.place}th`;
  return `Kings Daily #${dailyNumber(date)}\n${result.marks.join('')} ${result.total} points · ${place} of ${result.players}\n${url}`;
}

// ---------------------------------------------------------------- the court
// Each rung is one challenger (or company of them). Beat it to open the next.
export const LADDER = [
  { title: 'The Jester’s Game', foes: ['Pip the Jester'], difficulty: 'easy', layout: 'rows3', theme: 'classic', line: '“I never look before I leap!”', style: { noise: 4 } },
  { title: 'The Tavern Table', foes: ['Old Barnaby', 'Page Wren'], difficulty: 'easy', layout: 'rows3', theme: 'gold-rush', line: '“One more hand, then home.”', style: { burn: 1 } },
  { title: 'The Garden Party', foes: ['Lady Marigold'], difficulty: 'medium', layout: 'rows4', theme: 'forest-rave', line: '“Patience grows the best roses.”', style: { burn: 3.5 } },
  { title: 'The Guardroom', foes: ['Sir Rook', 'Pip the Jester'], difficulty: 'medium', layout: 'rows4', theme: 'midnight-club', line: '“Hold the line.”', style: {} },
  { title: 'The Masquerade', foes: ['Dame Isolde', 'Lady Marigold', 'Sir Rook'], difficulty: 'medium', layout: 'rows4', theme: 'royal-velvet', chaos: true, line: '“Every mask hides a Queen.”', style: {} },
  { title: 'The Falconry', foes: ['Lord Vane'], difficulty: 'hard', layout: 'rows4', theme: 'crimson-pulse', line: '“I see every card you throw away.”', style: { burn: 1.5 } },
  { title: 'The Jewel Room', foes: ['The Duchess', 'Magister Crow'], difficulty: 'hard', layout: 'rows5', theme: 'aurora', line: '“Darling, you cannot afford this table.”', style: {} },
  { title: 'The Throne Room', foes: ['The Duchess', 'Lord Vane', 'The King'], difficulty: 'hard', layout: 'rows4', theme: 'monochrome', chaos: true, line: '“Kneel, or take the crown.”', style: {} },
];
