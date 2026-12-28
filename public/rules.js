// Kings (Golf-style card game) — pure game engine. No DOM, no network.
// applyMove(game, playerId, move) clones, validates, returns the next state (or throws).

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['S', 'H', 'D', 'C'];

export function rankValue(rank) {
  if (rank === 'K') return 0;
  if (rank === 'A') return 1;
  if (rank === 'J' || rank === 'Q') return 10;
  return parseInt(rank, 10);
}

function freshDeck(deckCount) {
  const cards = [];
  let id = 0;
  for (let d = 0; d < deckCount; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({ id: `${rank}${suit}-${id++}`, rank, suit });
      }
    }
  }
  return cards;
}

// Deterministic-shuffle-by-seed so every client computes the same deal from the
// same seed instead of trusting a shuffle done on one device.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(cards, seed) {
  const rng = mulberry32(seed);
  const arr = cards.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function layoutCols(layout) {
  if (layout === 'rows3') return 3;
  if (layout === 'rows5') return 5;
  return 4; // 'rows4' and any unrecognized value default to the original 2x4
}

export function gridSize(layout) {
  return layoutCols(layout) * 2;
}

// Fewest decks that still leaves a healthy draw pile after the deal, so players
// never have to work this out (or get blocked by it) themselves.
export function decksFor(playerCount, layout) {
  return playerCount * gridSize(layout) + 1 + 12 <= 52 ? 1 : 2;
}

// ---------------------------------------------------------------- setup

// `lives` sets how many crowns each player starts with (Blitz uses 2). `roundLimit`
// switches to points play: nobody is knocked out and the lowest total wins.
// `chaos` turns on the Royal Chaos powers.
export function newGame({ playerIds, deckCount, layout, seed, lives = 4, roundLimit = 0, chaos = false }) {
  if (playerIds.length < 2 || playerIds.length > 8) throw new Error('need 2-8 players');
  const size = gridSize(layout);
  const deck = shuffle(freshDeck(deckCount), seed);
  if (deck.length < playerIds.length * size + 1) throw new Error('not enough cards for this many players/deck count');

  const players = {};
  let cursor = 0;
  for (const pid of playerIds) {
    const cells = deck.slice(cursor, cursor + size).map((c) => ({ ...c, faceUp: false }));
    cursor += size;
    players[pid] = { cells, lives, out: false, total: 0 };
  }
  const burnTop = deck[cursor++];
  const drawPile = deck.slice(cursor);

  const game = {
    layout,
    deckCount,
    order: playerIds.slice(),
    players,
    drawPile,
    burnPile: [burnTop],
    phase: 'play', // 'play' -> 'lastTurn' -> 'roundEnd' -> 'gameOver'
    dealer: 0, // index into order
    turnIndex: 0, // index into order (skips eliminated players) — set below to left of dealer
    // playerId -> true once they've flipped their reveal column. A player's very
    // first turn each round is: reveal a column, THEN immediately take a full normal
    // turn (draw/discard-or-swap) before play passes to the next player — it is not
    // a separate go-around.
    revealed: {},
    caller: null, // playerId who went all-face-up first
    lastTurnRemaining: [], // playerIds still owed a final turn
    round: 1,
    lastRoundScores: null,
    holding: null, // { card, from: 'deck'|'burn' } — card the current player has drawn
    // `last` describes the most recent action so every client can animate it, not
    // just the one that made it. `seq` only ever goes up.
    seq: 1,
    last: { type: 'deal' },
    gid: seed,
    startLives: lives,
    roundLimit,
    chaos,
    power: null, // { type: 'spy'|'heist', pid } while a Chaos power is waiting to be used
    outOrder: [], // groups of playerIds in the order they were knocked out
    winner: null,
  };
  game.turnIndex = nextTurnIndex(game, game.dealer);
  return game;
}

function activeOrder(game) {
  return game.order.filter((pid) => !game.players[pid].out);
}

function nextTurnIndex(game, fromIndex) {
  const order = game.order;
  const n = order.length;
  for (let step = 1; step <= n; step++) {
    const idx = (fromIndex + step) % n;
    if (!game.players[order[idx]].out) return idx;
  }
  return fromIndex;
}

export function currentPlayer(game) {
  return game.order[game.turnIndex];
}

function columnIndices(layout, col) {
  const cols = layoutCols(layout);
  if (col < 0 || col >= cols) throw new Error('bad column');
  return [col, col + cols]; // top row 0..cols-1, bottom row cols..2*cols-1
}

function allFaceUp(cells) {
  return cells.every((c) => c.faceUp);
}

function clone(game) {
  return JSON.parse(JSON.stringify(game));
}

// ---------------------------------------------------------------- moves

export function applyMove(gameIn, pid, move) {
  const game = clone(gameIn);
  if (game.phase === 'gameOver') throw new Error('game is over');
  if (game.players[pid]?.out) throw new Error('player is out');
  game.seq = (game.seq || 0) + 1;

  if (game.phase === 'play' || game.phase === 'lastTurn') return applyPlay(game, pid, move);
  throw new Error(`no moves accepted in phase ${game.phase}`);
}

function applyPlay(game, pid, move) {
  if (currentPlayer(game) !== pid) throw new Error('not your turn');

  if (!game.revealed[pid]) {
    if (move.type !== 'revealColumn') throw new Error('must reveal a column first');
    const cols = columnIndices(game.layout, move.col);
    for (const i of cols) game.players[pid].cells[i].faceUp = true;
    game.revealed[pid] = true;
    game.last = { type: 'reveal', pid, col: move.col };
    return game; // same player's turn continues — they now draw as normal
  }
  if (move.type === 'revealColumn') throw new Error('already revealed this round');

  if (game.power) return applyPower(game, pid, move);

  if (move.type === 'draw') {
    if (game.holding) throw new Error('already holding a card, must play it first');
    if (move.from === 'deck') {
      if (game.drawPile.length === 0) reshuffleBurnIntoDraw(game);
      if (game.drawPile.length === 0) throw new Error('no cards left to draw');
      const card = game.drawPile.pop();
      game.holding = { card, from: 'deck' };
      game.last = { type: 'draw', pid, from: 'deck' };
    } else if (move.from === 'burn') {
      if (game.burnPile.length === 0) throw new Error('burn pile is empty');
      const card = game.burnPile.pop();
      game.holding = { card, from: 'burn' };
      game.last = { type: 'draw', pid, from: 'burn' };
    } else {
      throw new Error('bad draw source');
    }
    return game;
  }

  if (!game.holding) throw new Error('must draw before acting');

  if (move.type === 'discard') {
    if (game.holding.from === 'burn') throw new Error('a burn-pile card must be swapped in');
    const { card } = game.holding;
    game.burnPile.push(card);
    game.last = { type: 'discard', pid };
    game.holding = null;
    const power = game.chaos ? POWERS[card.rank] : null;
    if (power && hasPowerTarget(game, pid, power)) {
      game.power = { type: power, pid };
      return game; // same turn: now use the power or pass
    }
    advanceTurnAfterAction(game, pid);
    return game;
  }

  if (move.type === 'swap') {
    const cells = game.players[pid].cells;
    if (!Number.isInteger(move.index) || move.index < 0 || move.index >= cells.length) throw new Error('bad cell index');
    const removed = cells[move.index];
    cells[move.index] = { ...game.holding.card, faceUp: true };
    game.burnPile.push({ id: removed.id, rank: removed.rank, suit: removed.suit });
    game.last = { type: 'swap', pid, index: move.index, from: game.holding.from };
    game.holding = null;
    checkAllFaceUp(game, pid);
    advanceTurnAfterAction(game, pid);
    return game;
  }

  throw new Error(`unknown move ${move.type}`);
}

// ---------------------------------------------------------------- Royal Chaos
// Discarding a freshly drawn Jack or Queen earns a power.
//   Jack  — Spy: turn any face-down card face up, yours or a rival's.
//   Queen — Heist: trade one of your cards for one of a rival's. Each slot keeps
//           its face-up/face-down state, so nobody's hand gets finished for them.
export const POWERS = { J: 'spy', Q: 'heist' };

// A hand is locked once its owner has called, or has taken their final turn.
export function isLocked(game, pid) {
  if (game.players[pid].out) return true;
  return game.phase === 'lastTurn' && !game.lastTurnRemaining.includes(pid);
}

export function canSpy(game, pid, target, index) {
  const cell = game.players[target]?.cells[index];
  if (!cell || cell.faceUp || game.players[target].out) return false;
  if (target === pid) return true;
  if (isLocked(game, target)) return false;
  // Never finish a rival's hand for them.
  return game.players[target].cells.filter((c) => !c.faceUp).length > 1;
}

export function canHeist(game, pid, target) {
  return target !== pid && !!game.players[target] && !isLocked(game, target);
}

function hasPowerTarget(game, pid, power) {
  return game.order.some((target) => (power === 'spy'
    ? game.players[target].cells.some((_, i) => canSpy(game, pid, target, i))
    : canHeist(game, pid, target)));
}

function applyPower(game, pid, move) {
  const { type } = game.power;
  if (move.type === 'skipPower') {
    game.last = { type: 'skip', pid };
  } else if (move.type === 'spy' && type === 'spy') {
    if (!canSpy(game, pid, move.target, move.index)) throw new Error('you can’t spy on that card');
    game.players[move.target].cells[move.index].faceUp = true;
    game.last = { type: 'spy', pid, target: move.target, index: move.index };
  } else if (move.type === 'heist' && type === 'heist') {
    const mine = game.players[pid].cells;
    const theirs = game.players[move.target]?.cells;
    if (!canHeist(game, pid, move.target) || !mine[move.index] || !theirs[move.targetIndex]) throw new Error('you can’t take that card');
    const a = mine[move.index];
    const b = theirs[move.targetIndex];
    mine[move.index] = { ...b, faceUp: a.faceUp };
    theirs[move.targetIndex] = { ...a, faceUp: b.faceUp };
    game.last = { type: 'heist', pid, index: move.index, target: move.target, targetIndex: move.targetIndex };
  } else throw new Error('use your power or pass');
  game.power = null;
  if (move.type === 'spy') checkAllFaceUp(game, pid);
  advanceTurnAfterAction(game, pid);
  return game;
}

function reshuffleBurnIntoDraw(game) {
  if (game.burnPile.length <= 1) return; // keep the visible top card
  const top = game.burnPile.pop();
  game.drawPile = shuffle(game.burnPile, (game.gid + game.seq * 7919) % 2147483647);
  game.burnPile = [top];
}

function checkAllFaceUp(game, pid) {
  if (game.caller) return; // someone already called it
  if (allFaceUp(game.players[pid].cells)) {
    game.caller = pid;
    game.phase = 'lastTurn';
    game.lastTurnRemaining = activeOrder(game).filter((p) => p !== pid);
  }
}

function advanceTurnAfterAction(game, pid) {
  if (game.phase === 'lastTurn') {
    game.lastTurnRemaining = game.lastTurnRemaining.filter((p) => p !== pid);
    // Whatever they decided on their one remaining turn, their hand is now locked in —
    // reveal the rest of it immediately rather than waiting for everyone else to finish.
    for (const cell of game.players[pid].cells) cell.faceUp = true;
    if (game.lastTurnRemaining.length === 0) {
      finishRound(game);
      return;
    }
  }
  game.turnIndex = nextTurnIndex(game, game.turnIndex);
}

// ---------------------------------------------------------------- scoring

export function columnScore(cells, layout, col) {
  const [a, b] = columnIndices(layout, col);
  const ca = cells[a];
  const cb = cells[b];
  if (ca.rank === cb.rank) return 0;
  return rankValue(ca.rank) + rankValue(cb.rank);
}

export function playerScore(cells, layout) {
  const cols = layoutCols(layout);
  let total = 0;
  for (let c = 0; c < cols; c++) total += columnScore(cells, layout, c);
  return total;
}

// The score from only what's currently visible on the table — every face-down cell
// is simply not counted, same as a human watching would tally it. Used for the live
// running score display; never leaks a hidden card's value.
export function visibleScore(cells, layout) {
  const cols = layoutCols(layout);
  let total = 0;
  let hiddenCount = 0;
  for (let c = 0; c < cols; c++) {
    const [a, b] = columnIndices(layout, c);
    const ca = cells[a], cb = cells[b];
    if (ca.faceUp && cb.faceUp) total += ca.rank === cb.rank ? 0 : rankValue(ca.rank) + rankValue(cb.rank);
    else if (ca.faceUp) total += rankValue(ca.rank);
    else if (cb.faceUp) total += rankValue(cb.rank);
    if (!ca.faceUp) hiddenCount++;
    if (!cb.faceUp) hiddenCount++;
  }
  return { total, hiddenCount };
}

function finishRound(game) {
  // reveal everything for scoring
  for (const pid of game.order) {
    if (game.players[pid].out) continue;
    for (const cell of game.players[pid].cells) cell.faceUp = true;
  }
  const scores = {};
  for (const pid of activeOrder(game)) scores[pid] = playerScore(game.players[pid].cells, game.layout);
  game.lastRoundScores = scores;
  for (const pid of Object.keys(scores)) game.players[pid].total = (game.players[pid].total || 0) + scores[pid];

  if (game.roundLimit) {
    if (game.round < game.roundLimit) { game.phase = 'roundEnd'; return; }
    game.phase = 'gameOver';
    const best = Math.min(...game.order.map((pid) => game.players[pid].total));
    const leaders = game.order.filter((pid) => game.players[pid].total === best);
    game.winner = leaders.length === 1 ? leaders[0] : null;
    return;
  }

  const maxScore = Math.max(...Object.values(scores));
  const losers = Object.keys(scores).filter((pid) => scores[pid] === maxScore);
  const fallen = [];
  for (const pid of losers) {
    game.players[pid].lives -= 1;
    if (game.players[pid].lives <= 0) { game.players[pid].out = true; fallen.push(pid); }
  }
  if (fallen.length) game.outOrder = [...(game.outOrder || []), fallen];

  const remaining = activeOrder(game);
  game.phase = remaining.length <= 1 ? 'gameOver' : 'roundEnd';
  if (game.phase === 'gameOver') game.winner = remaining[0] || null;
}

// Finishing position of every player in a finished game (1 = winner).
export function placings(game) {
  const out = {};
  if (game.roundLimit) {
    for (const pid of game.order) {
      out[pid] = 1 + game.order.filter((o) => game.players[o].total < game.players[pid].total).length;
    }
    return out;
  }
  let place = 1;
  const groups = [activeOrder(game), ...(game.outOrder || []).slice().reverse()];
  for (const group of groups) {
    for (const pid of group) out[pid] = place;
    place += group.length;
  }
  return out;
}

// ---------------------------------------------------------------- next round

export function startNextRound(gameIn, { seed } = {}) {
  const game = clone(gameIn);
  if (game.phase !== 'roundEnd') throw new Error('round is not over');
  const remaining = activeOrder(game);
  const size = gridSize(game.layout);
  const deck = shuffle(freshDeck(game.deckCount), seed);
  if (deck.length < remaining.length * size + 1) throw new Error('not enough cards for this many players/deck count');

  let cursor = 0;
  for (const pid of remaining) {
    game.players[pid].cells = deck.slice(cursor, cursor + size).map((c) => ({ ...c, faceUp: false }));
    cursor += size;
  }
  const burnTop = deck[cursor++];
  game.drawPile = deck.slice(cursor);
  game.burnPile = [burnTop];
  game.phase = 'play';
  game.revealed = {};
  game.caller = null;
  game.lastTurnRemaining = [];
  game.holding = null;
  game.power = null;
  game.round += 1;
  game.seq = (game.seq || 0) + 1;
  game.last = { type: 'deal' };
  game.dealer = nextTurnIndex(game, game.dealer);
  game.turnIndex = nextTurnIndex(game, game.dealer);
  return game;
}
