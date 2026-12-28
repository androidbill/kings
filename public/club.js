// A friends' table: a standing code your group keeps, with a monthly season,
// head-to-head records and a crown for whoever is ahead. It lives alongside the
// game rooms, under keys no room code can collide with.
import { backend, playerId } from './online.js';

const SAVED = 'kings_clubs';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const path = (code, ...rest) => ['rooms', `t-${code}`, ...rest];

export function savedClubs() {
  try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; }
}
function remember(code, name) {
  const rest = savedClubs().filter((c) => c.code !== code);
  localStorage.setItem(SAVED, JSON.stringify([{ code, name }, ...rest].slice(0, 6)));
}
export function forgetClub(code) {
  localStorage.setItem(SAVED, JSON.stringify(savedClubs().filter((c) => c.code !== code)));
}

export async function createClub(tableName, member) {
  const fb = await backend();
  let code = '';
  for (let tries = 0; tries < 10 && !code; tries++) {
    const candidate = Array.from({ length: 6 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    if (!(await fb.get(fb.at(...path(candidate)))).exists()) code = candidate;
  }
  if (!code) throw new Error('Couldn’t make a table just now. Try again.');
  await fb.set(fb.at(...path(code)), {
    createdAt: Date.now(), name: tableName,
    members: { [playerId()]: { ...member, joinedAt: Date.now() } },
  });
  remember(code, tableName);
  return code;
}

export async function joinClub(rawCode, member) {
  const fb = await backend();
  const code = rawCode.trim().toUpperCase();
  if (!/^[A-Z]{6}$/.test(code)) throw new Error('A table code is six letters.');
  const snap = await fb.get(fb.at(...path(code)));
  if (!snap.exists()) throw new Error('No table with that code.');
  await fb.update(fb.at(...path(code, 'members', playerId())), { ...member, joinedAt: Date.now() });
  remember(code, snap.val().name);
  return code;
}

export async function watchClub(code, onChange) {
  const fb = await backend();
  return fb.onValue(fb.at(...path(code)), (snap) => onChange(snap.val()));
}

export async function setClubRoom(code, room) {
  const fb = await backend();
  await fb.update(fb.at(...path(code)), { room });
}

// Keyed by the game, so writing it twice changes nothing.
export async function recordClubResult(code, key, result) {
  const fb = await backend();
  await fb.set(fb.at(...path(code, 'results', key)), result);
}

const month = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}`; };

export function standings(club, now = Date.now()) {
  const rows = new Map(Object.entries(club.members || {}).map(([pid, m]) => [pid, { pid, name: m.name, avatar: m.avatar, games: 0, wins: 0, points: 0 }]));
  for (const result of Object.values(club.results || {})) {
    if (month(result.ts) !== month(now)) continue;
    const size = Object.keys(result.places || {}).length;
    for (const [pid, place] of Object.entries(result.places || {})) {
      const row = rows.get(pid);
      if (!row) continue;
      row.games++;
      row.wins += place === 1 ? 1 : 0;
      row.points += size - place; // one point for every player you finished above
    }
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins);
}

export function champion(club, now) {
  const [first, second] = standings(club, now);
  if (!first?.points) return null;
  return second && second.points === first.points && second.wins === first.wins ? null : first.pid;
}

export function headToHead(club, me, other) {
  let won = 0, lost = 0;
  for (const { places = {} } of Object.values(club.results || {})) {
    if (!(me in places) || !(other in places)) continue;
    if (places[me] < places[other]) won++;
    else if (places[me] > places[other]) lost++;
  }
  return { won, lost };
}
