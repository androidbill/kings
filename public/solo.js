// Solo game controller: you against the court's characters, in quick games, the
// Daily Deal or a rung of the ladder.
import { newGame, applyMove, startNextRound, currentPlayer, decksFor, placings } from './rules.js';
import { pickBotMove } from './bot.js';
import { modeOf, LADDER, DAILY_ROUNDS, seedFor, rngFor, saveDailyResult, dailyStreak, dailyResults } from './modes.js';
import { recordDaily, recordRung } from './profile.js';

const SAVE_KEY = 'kings_solo2';
const DAILY_KEY = 'kings_daily_save';

export const BOTS = {
  easy: [
    { name: 'Pip the Jester', short: 'Pip', icon: '🃏', hue: 135 },
    { name: 'Old Barnaby', short: 'Barnaby', icon: '🍺', hue: 30 },
    { name: 'Page Wren', short: 'Wren', icon: '🪶', hue: 185 },
  ],
  medium: [
    { name: 'Lady Marigold', short: 'Marigold', icon: '🌼', hue: 45 },
    { name: 'Sir Rook', short: 'Rook', icon: '🛡️', hue: 215 },
    { name: 'Dame Isolde', short: 'Isolde', icon: '🌹', hue: 345 },
  ],
  hard: [
    { name: 'Lord Vane', short: 'Vane', icon: '🦅', hue: 265 },
    { name: 'The Duchess', short: 'Duchess', icon: '💎', hue: 305 },
    { name: 'Magister Crow', short: 'Crow', icon: '🔮', hue: 235 },
  ],
};
const KING = { name: 'The King', short: 'King', icon: '👑', hue: 50 };
export const characterNamed = (name) => [...BOTS.easy, ...BOTS.medium, ...BOTS.hard, KING].find((b) => b.name === name);

export const BOT_DELAY = { relaxed: 700, quick: 120, instant: 0 };

const seed = () => Math.floor(Math.random() * 2147483646) + 1;
const isLive = (game) => game.phase === 'play' || game.phase === 'lastTurn';

const load = (key) => {
  try {
    const s = JSON.parse(localStorage.getItem(key));
    return s?.game && s.game.phase !== 'gameOver' ? s : null;
  } catch { return null; }
};
export const loadSoloSave = () => load(SAVE_KEY);
export const clearSoloSave = () => localStorage.removeItem(SAVE_KEY);
export function loadDailySave(date) {
  const s = load(DAILY_KEY);
  return s?.settings.date === date ? s : null;
}

/**
 * settings: { kind: 'quick'|'daily'|'ladder', bots, difficulty, layout, timer,
 *             mode, rung, date }
 */
export function createSolo({ settings, resume, table, getSpeed, getCardBack, getIcon, overAction, onError }) {
  const config = { kind: 'quick', mode: 'classic', ...(resume?.settings || settings) };
  const key = config.kind === 'daily' ? DAILY_KEY : SAVE_KEY;
  const rung = config.kind === 'ladder' ? LADDER[config.rung] : null;
  const myId = 'you';
  let game, seats, roundScores = [], turnStartedAt, stall = 0, alive = true, botRun = 0, clock = 0;

  // The Daily Deal must play out the same for everyone who makes the same moves.
  const roundSeed = (round) => (config.kind === 'daily' ? seedFor(config.date, round) : seed());

  function lineUp() {
    if (rung) return rung.foes.map((name) => ({ ...characterNamed(name), bot: rung.difficulty, style: rung.style }));
    const rng = config.kind === 'daily' ? rngFor(config.date, 'foes') : Math.random;
    const pool = BOTS[config.difficulty].slice().sort(() => rng() - 0.5);
    return pool.slice(0, config.bots).map((b) => ({ ...b, bot: config.difficulty }));
  }

  function deal() {
    seats = { you: { name: 'You', icon: getIcon(), hue: 42 } };
    lineUp().forEach((b, i) => { seats[`bot${i + 1}`] = b; });
    const ids = Object.keys(seats);
    const mode = modeOf(config.mode);
    roundScores = [];
    game = newGame({
      playerIds: ids, layout: config.layout, deckCount: decksFor(ids.length, config.layout), seed: roundSeed(1),
      lives: mode.lives, chaos: rung ? !!rung.chaos : !!mode.chaos,
      roundLimit: config.kind === 'daily' ? DAILY_ROUNDS : 0,
    });
  }

  function save() {
    if (game.phase === 'gameOver') localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ game, seats, settings: config, roundScores }));
  }

  // Bank the things that only happen once a game is over.
  function settle() {
    if (game.phase !== 'gameOver') return;
    if (config.kind === 'ladder' && game.winner === myId) recordRung(config.rung + 1, LADDER.length);
    if (config.kind === 'daily' && !dailyResults()[config.date]) {
      saveDailyResult(config.date, {
        total: game.players[myId].total,
        place: placings(game)[myId],
        players: game.order.length,
        marks: roundScores.map((s) => (s[myId] === Math.min(...Object.values(s)) ? '🟩' : s[myId] === Math.max(...Object.values(s)) ? '🟥' : '🟨')),
      });
      recordDaily(dailyStreak(config.date));
    }
  }

  function view() {
    return {
      mode: 'solo', kind: config.kind, myId, game, order: game.order, names: seats,
      cardBack: getCardBack(), canAdvance: true, difficulty: rung?.difficulty || config.difficulty,
      turnSeconds: config.timer,
      overAction: game.phase === 'gameOver' ? overAction(config, game) : null,
      remaining: () => (config.timer && isLive(game) ? turnStartedAt + config.timer * 1000 - Date.now() : null),
    };
  }

  function commit(next) {
    const before = currentPlayer(game);
    const roundBefore = game.round;
    const wasLive = isLive(game);
    game = next;
    stall = game.phase === 'play' && game.round === roundBefore ? stall + 1 : 0;
    if (currentPlayer(game) !== before || game.round !== roundBefore) turnStartedAt = Date.now();
    if (wasLive && !isLive(game)) { roundScores.push(game.lastRoundScores); settle(); }
    save();
    table.update(view());
    runBot();
  }

  function botMove(pid) {
    const rng = config.kind === 'daily' ? rngFor(config.date, game.seq) : Math.random;
    return pickBotMove(game, pid, seats[pid].bot, game.phase === 'play' && stall > 150, rng, seats[pid].style);
  }

  async function runBot() {
    const run = ++botRun;
    await table.idle();
    const stale = () => !alive || run !== botRun;
    if (stale() || !isLive(game)) return;
    const pid = currentPlayer(game);
    if (pid === myId) return;
    await new Promise((r) => setTimeout(r, BOT_DELAY[getSpeed()] ?? 120));
    if (stale()) return;
    commit(applyMove(game, pid, botMove(pid)));
  }

  function send(move) {
    if (!alive || currentPlayer(game) !== myId) return;
    try { commit(applyMove(game, myId, move)); } catch (err) { onError(err.message); }
  }

  function tick() {
    if (!alive || !config.timer || !isLive(game) || currentPlayer(game) !== myId || table.busy()) return;
    if (turnStartedAt + config.timer * 1000 <= Date.now()) send(pickBotMove(game, myId, 'medium'));
  }

  function begin() {
    turnStartedAt = Date.now();
    stall = 0;
    save();
    table.update(view());
    runBot();
  }

  return {
    mode: 'solo',
    kind: config.kind,
    config,
    start() {
      if (resume) { ({ game, seats } = resume); roundScores = resume.roundScores || []; }
      else deal();
      begin();
      clock = setInterval(tick, 500);
    },
    send,
    nextRound() {
      if (game.phase !== 'roundEnd') return;
      commit(startNextRound(game, { seed: roundSeed(game.round + 1) }));
    },
    rematch() {
      botRun++;
      deal();
      begin();
    },
    refresh() { table.update(view()); },
    stop() { alive = false; clearInterval(clock); },
    quit() {
      alive = false;
      clearInterval(clock);
      // Walking away from the Daily Deal uses up today's try.
      if (config.kind === 'daily' && game.phase !== 'gameOver') saveDailyResult(config.date, { forfeit: true });
      localStorage.removeItem(key);
    },
  };
}
