// Things you earn by playing. Everything that was free before stays free.
import { getProfile } from './profile.js';
import { dailyStreak } from './modes.js';
import { CARD_BACKS } from './cardbacks.js';
import { THEMES } from './themes.js';

export const AVATARS = [
  { id: 'guest', icon: '👤', name: 'Traveller' },
  { id: 'fox', icon: '🦊', name: 'Fox', lock: { xp: 100 } },
  { id: 'wizard', icon: '🧙', name: 'Wizard', lock: { daily: 3 } },
  { id: 'knight', icon: '⚔️', name: 'Champion', lock: { rung: 4 } },
  { id: 'dragon', icon: '🐉', name: 'Dragon', lock: { xp: 1200 } },
  { id: 'crown', icon: '👑', name: 'Sovereign', lock: { rung: 8 } },
];

export const EFFECTS = [
  { id: 'gold', name: 'Gold shower', colors: ['#fff3c4', '#ffd66e', '#e8ab30', '#ffffff', '#d92b4b', '#4267d9', '#2bb37f'] },
  { id: 'roses', name: 'Rose petals', lock: { rung: 3 }, colors: ['#ff4d6d', '#ff8fa3', '#be123c', '#ffd1dc'] },
  { id: 'frost', name: 'Starfall', lock: { daily: 7 }, colors: ['#e0f2fe', '#7dd3fc', '#a78bfa', '#ffffff'] },
];
export const effectById = (id) => EFFECTS.find((e) => e.id === id) || EFFECTS[0];
export const avatarIcon = (id) => (AVATARS.find((a) => a.id === id) || AVATARS[0]).icon;

export function isUnlocked(item) {
  const lock = item?.lock;
  if (!lock) return true;
  const p = getProfile();
  if (lock.xp) return p.xp >= lock.xp;
  if (lock.rung) return p.rung >= lock.rung;
  if (lock.daily) return Math.max(p.bestDaily, dailyStreak()) >= lock.daily;
  return false;
}

export function lockText({ lock }) {
  if (lock.xp) return `Earn ${lock.xp} XP`;
  if (lock.rung) return `Beat rung ${lock.rung} of the court`;
  return `Play the Daily Deal ${lock.daily} days running`;
}

const all = () => [
  ...CARD_BACKS.map((x) => ({ ...x, kind: 'Card back' })), ...THEMES.map((x) => ({ ...x, kind: 'Table' })),
  ...AVATARS.map((x) => ({ ...x, kind: 'Avatar' })), ...EFFECTS.map((x) => ({ ...x, kind: 'Victory' })),
].filter((x) => x.lock);

export const openRewards = () => new Set(all().filter(isUnlocked).map((x) => `${x.kind}: ${x.name}`));
export const nextRewards = (n = 3) => all().filter((x) => !isUnlocked(x)).slice(0, n);
