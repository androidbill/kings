// Local player profile: lifetime stats, court rank and achievements.
const KEY = 'kings_profile';

export const RANKS_LADDER = [
  { xp: 0, name: 'Peasant' }, { xp: 100, name: 'Squire' }, { xp: 300, name: 'Knight' },
  { xp: 650, name: 'Baron' }, { xp: 1200, name: 'Viscount' }, { xp: 2000, name: 'Earl' },
  { xp: 3200, name: 'Duke' }, { xp: 5000, name: 'Prince' }, { xp: 8000, name: 'King' },
];

export const ACHIEVEMENTS = [
  { id: 'first-win', name: 'First Blood', desc: 'Win a game' },
  { id: 'pair', name: 'Matchmaker', desc: 'Cancel a column with a pair' },
  { id: 'two-kings', name: 'Royal Company', desc: 'Finish a round holding two Kings' },
  { id: 'zero', name: 'Flawless', desc: 'Score 0 in a round' },
  { id: 'untouched', name: 'Untouchable', desc: 'Win without losing a life' },
  { id: 'hard-win', name: 'Giant Slayer', desc: 'Beat Hard bots' },
  { id: 'streak-3', name: 'On a Roll', desc: 'Win 3 games in a row' },
  { id: 'games-25', name: 'Regular at Court', desc: 'Play 25 games' },
  { id: 'trio', name: 'Royal Trio', desc: 'Finish a round holding three Kings' },
  { id: 'comeback', name: 'From the Brink', desc: 'Win a game after being down to your last crown' },
  { id: 'daily-7', name: 'Devoted', desc: 'Play the Daily Deal 7 days running' },
  { id: 'court', name: 'Long Live You', desc: 'Conquer every rung of the court' },
];

const blank = () => ({ games: 0, wins: 0, rounds: 0, xp: 0, streak: 0, bestStreak: 0, bestRound: null, pairs: 0, unlocked: [], counted: [], rung: 0, bestDaily: 0 });

export function getProfile() {
  try { return { ...blank(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return blank(); }
}
function save(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ }
}

export function rankFor(xp) {
  let i = RANKS_LADDER.length - 1;
  while (i > 0 && xp < RANKS_LADDER[i].xp) i--;
  const here = RANKS_LADDER[i];
  const next = RANKS_LADDER[i + 1];
  return { name: here.name, next: next?.name, toNext: next ? next.xp - xp : 0, progress: next ? (xp - here.xp) / (next.xp - here.xp) : 1 };
}

function unlock(p, id, out) {
  if (p.unlocked.includes(id)) return;
  p.unlocked.push(id);
  out.push(ACHIEVEMENTS.find((a) => a.id === id));
}

// Rounds and games are recorded once even if the same state renders again after a
// reload or a reconnect.
function once(p, key) {
  if (p.counted.includes(key)) return false;
  p.counted.push(key);
  if (p.counted.length > 80) p.counted.splice(0, p.counted.length - 80);
  return true;
}

export function recordRound(key, { score, kings, pairs }) {
  const p = getProfile();
  if (!once(p, `r:${key}`)) return { xp: 0, achievements: [] };
  const got = [];
  const xp = 10 + Math.max(0, 20 - score) + pairs * 3;
  p.rounds++;
  p.xp += xp;
  p.pairs += pairs;
  p.bestRound = p.bestRound === null ? score : Math.min(p.bestRound, score);
  if (pairs) unlock(p, 'pair', got);
  if (kings >= 2) unlock(p, 'two-kings', got);
  if (kings >= 3) unlock(p, 'trio', got);
  if (score === 0) unlock(p, 'zero', got);
  save(p);
  return { xp, achievements: got };
}

export function recordGame(key, { won, untouched, hardBots, comeback }) {
  const p = getProfile();
  if (!once(p, `g:${key}`)) return { xp: 0, achievements: [] };
  const got = [];
  const xp = won ? 100 + (hardBots ? 60 : 0) : 25;
  p.games++;
  p.xp += xp;
  if (won) {
    p.wins++;
    p.streak++;
    p.bestStreak = Math.max(p.bestStreak, p.streak);
    unlock(p, 'first-win', got);
    if (untouched) unlock(p, 'untouched', got);
    if (hardBots) unlock(p, 'hard-win', got);
    if (comeback) unlock(p, 'comeback', got);
    if (p.streak >= 3) unlock(p, 'streak-3', got);
  } else p.streak = 0;
  if (p.games >= 25) unlock(p, 'games-25', got);
  save(p);
  return { xp, achievements: got };
}

export function recordRung(n, total) {
  const p = getProfile();
  if (n > p.rung) { p.rung = n; p.xp += 80; }
  if (p.rung >= total) unlock(p, 'court', []);
  save(p);
}

export function recordDaily(streak) {
  const p = getProfile();
  p.bestDaily = Math.max(p.bestDaily, streak);
  p.xp += 40 + Math.min(streak, 10) * 5;
  if (streak >= 7) unlock(p, 'daily-7', []);
  save(p);
}
