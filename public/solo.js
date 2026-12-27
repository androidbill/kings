// Solo game controller: you against up to three characters.
import { newGame, applyMove, startNextRound, currentPlayer, decksFor } from './rules.js';
import { pickBotMove } from './bot.js';

const SAVE_KEY = 'kings_solo2';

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

export const BOT_DELAY = { relaxed: 700, quick: 120, instant: 0 };

const seed = () => Math.floor(Math.random() * 2147483646) + 1;
const isLive = (game) => game.phase === 'play' || game.phase === 'lastTurn';

export function loadSoloSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY));
    return s?.game && s.game.phase !== 'gameOver' ? s : null;
  } catch { return null; }
}
export function clearSoloSave() { localStorage.removeItem(SAVE_KEY); }

export function createSolo({ settings, resume, table, getSpeed, getCardBack, onError }) {
  const config = resume?.settings || settings;
  const myId = 'you';
  let game, seats, turnStartedAt, stall = 0, alive = true, botRun = 0, clock = 0;

  function deal() {
    const difficulties = Array.from({ length: config.bots }, () => config.difficulty);
    const pool = BOTS[config.difficulty].slice().sort(() => Math.random() - 0.5);
    seats = { you: { name: 'You', icon: '👤', hue: 42 } };
    difficulties.forEach((d, i) => { seats[`bot${i + 1}`] = { ...pool[i], bot: d }; });
    const ids = Object.keys(seats);
    game = newGame({ playerIds: ids, deckCount: decksFor(ids.length, config.layout), layout: config.layout, seed: seed() });
  }

  function save() {
    if (game.phase === 'gameOver') clearSoloSave();
    else localStorage.setItem(SAVE_KEY, JSON.stringify({ game, seats, settings: config }));
  }

  function view() {
    return {
      mode: 'solo', myId, game, order: game.order, names: seats,
      cardBack: getCardBack(), canAdvance: true, difficulty: config.difficulty,
      turnSeconds: config.timer,
      remaining: () => (config.timer && isLive(game) ? turnStartedAt + config.timer * 1000 - Date.now() : null),
    };
  }

  function commit(next) {
    const before = currentPlayer(game);
    const roundBefore = game.round;
    game = next;
    stall = game.phase === 'play' && game.round === roundBefore ? stall + 1 : 0;
    if (currentPlayer(game) !== before || game.round !== roundBefore) turnStartedAt = Date.now();
    save();
    table.update(view());
    runBot();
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
    const move = pickBotMove(game, pid, seats[pid].bot, game.phase === 'play' && stall > 150);
    commit(applyMove(game, pid, move));
  }

  function send(move) {
    if (!alive || currentPlayer(game) !== myId) return;
    try { commit(applyMove(game, myId, move)); } catch (err) { onError(err.message); }
  }

  function tick() {
    if (!alive || !config.timer || !isLive(game) || currentPlayer(game) !== myId || table.busy()) return;
    if (turnStartedAt + config.timer * 1000 <= Date.now()) send(pickBotMove(game, myId, 'medium'));
  }

  return {
    mode: 'solo',
    start() {
      if (resume) ({ game, seats } = resume);
      else deal();
      turnStartedAt = Date.now();
      save();
      table.update(view());
      runBot();
      clock = setInterval(tick, 500);
    },
    send,
    nextRound() {
      if (game.phase !== 'roundEnd') return;
      commit(startNextRound(game, { seed: seed() }));
    },
    rematch() {
      botRun++;
      deal();
      turnStartedAt = Date.now();
      stall = 0;
      save();
      table.update(view());
      runBot();
    },
    refresh() { table.update(view()); },
    stop() { alive = false; clearInterval(clock); },
    quit() { alive = false; clearInterval(clock); clearSoloSave(); },
  };
}
