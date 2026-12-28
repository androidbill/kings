// Kings bot brain. A bot's move goes through the same applyMove() a human tap does
// and it only reads what a human could: its own face-up cells, the card it drew,
// the discard pile and (hard only) everyone else's face-up cards. It never peeks at
// the draw pile or a face-down card.
import { rankValue, RANKS, SUITS, layoutCols, canSpy, canHeist } from './rules.js';

const AVERAGE = 6.2; // mean value of an unseen card from a full deck

// Every bit of bot randomness goes through this, so the Daily Deal can seed it and
// give everyone the same opponents.
let random = Math.random;
// A character's quirks: `burn` is how good the discard has to be before they take
// it, `noise` is how much they second-guess their own judgement.
let quirks = {};

function unseenAverage(game, pid, difficulty) {
  if (difficulty === 'easy') return AVERAGE + (random() * 3 - 1.5);

  const counts = {};
  for (const r of RANKS) counts[r] = SUITS.length * game.deckCount;
  const consume = (rank) => { if (counts[rank] > 0) counts[rank]--; };

  for (const card of game.burnPile) consume(card.rank);
  if (game.holding) consume(game.holding.card.rank);
  for (const otherPid of difficulty === 'hard' ? game.order : [pid]) {
    for (const cell of game.players[otherPid]?.cells || []) if (cell.faceUp) consume(cell.rank);
  }

  let n = 0, sum = 0;
  for (const r of RANKS) { n += counts[r]; sum += counts[r] * rankValue(r); }
  return n ? sum / n : AVERAGE;
}

// Expected points of one column given what's visible. `null` = unknown card.
function columnEstimate(a, b, unseen) {
  if (a && b) return a === b ? 0 : rankValue(a) + rankValue(b);
  return (a ? rankValue(a) : unseen) + (b ? rankValue(b) : unseen);
}

// How many points swapping `rank` into cell `idx` is expected to save. Working on
// the whole column means a bot never breaks up its own matched pair by accident.
function swapGain(cells, cols, idx, rank, unseen) {
  const partner = cells[idx < cols ? idx + cols : idx - cols];
  const seen = (c) => (c.faceUp ? c.rank : null);
  return columnEstimate(seen(cells[idx]), seen(partner), unseen)
    - columnEstimate(rank, seen(partner), unseen);
}

function bestSwap(game, pid, rank, difficulty) {
  const cells = game.players[pid].cells;
  const cols = layoutCols(game.layout);
  const unseen = unseenAverage(game, pid, difficulty);
  let best = { index: 0, gain: -Infinity, score: -Infinity };
  cells.forEach((cell, index) => {
    const gain = swapGain(cells, cols, index, rank, unseen);
    let score = gain;
    // Sharp bots value information: at equal gain, turning an unknown card over is
    // better than shuffling a known one.
    if (difficulty !== 'easy' && !cell.faceUp) score += 0.3;
    if (difficulty === 'easy') score += random() * 14 - 7;
    if (quirks.noise) score += (random() * 2 - 1) * quirks.noise;
    if (score > best.score) best = { index, gain, score };
  });
  return best;
}

export function botRevealMove(game, pid, difficulty) {
  const cols = layoutCols(game.layout);
  const col = difficulty === 'hard' ? Math.floor(cols / 2) : Math.floor(random() * cols);
  return { type: 'revealColumn', col };
}

export function botDrawMove(game, pid, difficulty) {
  const burnTop = game.burnPile[game.burnPile.length - 1];
  if (!burnTop) return { type: 'draw', from: 'deck' };
  const { gain } = bestSwap(game, pid, burnTop.rank, difficulty);
  const threshold = quirks.burn ?? (difficulty === 'easy' ? 3.5 : 2);
  const deckDry = !game.drawPile.length && game.burnPile.length <= 1;
  return { type: 'draw', from: gain > threshold || deckDry ? 'burn' : 'deck' };
}

// forceProgress: the caller detected a long stall, so commit to flipping a
// face-down card and let the round end.
export function botActMove(game, pid, difficulty, forceProgress = false) {
  const { rank } = game.holding.card;
  const mustSwap = game.holding.from === 'burn';
  const cells = game.players[pid].cells;

  if (forceProgress) {
    const cols = layoutCols(game.layout);
    const unseen = unseenAverage(game, pid, difficulty);
    const hidden = cells.map((c, i) => (c.faceUp ? null : i)).filter((i) => i !== null);
    if (hidden.length) {
      hidden.sort((x, y) => swapGain(cells, cols, y, rank, unseen) - swapGain(cells, cols, x, rank, unseen));
      return { type: 'swap', index: hidden[0] };
    }
  }

  const best = bestSwap(game, pid, rank, difficulty);
  if (!mustSwap && best.gain <= 0) return { type: 'discard' };
  return { type: 'swap', index: best.index };
}

// Chaos powers. Spying turns over one of the bot's own cards; a heist only happens
// when the cards it can see say it comes out ahead.
export function botPowerMove(game, pid, difficulty) {
  const cells = game.players[pid].cells;
  if (game.power.type === 'spy') {
    const hidden = cells.map((_, i) => i).filter((i) => canSpy(game, pid, pid, i));
    if (!hidden.length) return { type: 'skipPower' };
    return { type: 'spy', target: pid, index: hidden[Math.floor(random() * hidden.length)] };
  }
  const cols = layoutCols(game.layout);
  const unseen = unseenAverage(game, pid, difficulty);
  let best = null;
  for (const target of game.order) {
    if (!canHeist(game, pid, target)) continue;
    game.players[target].cells.forEach((theirs, targetIndex) => {
      if (!theirs.faceUp) return;
      cells.forEach((mine, index) => {
        if (!mine.faceUp) return;
        const gain = swapGain(cells, cols, index, theirs.rank, unseen);
        if (gain > 1 && (!best || gain > best.gain)) best = { gain, move: { type: 'heist', index, target, targetIndex } };
      });
    });
  }
  return best ? best.move : { type: 'skipPower' };
}

export function pickBotMove(game, pid, difficulty, forceProgress = false, rng = Math.random, style = {}) {
  random = rng;
  quirks = style;
  if (game.power) return botPowerMove(game, pid, difficulty);
  if (!game.revealed[pid]) return botRevealMove(game, pid, difficulty);
  if (!game.holding) return botDrawMove(game, pid, difficulty);
  return botActMove(game, pid, difficulty, forceProgress);
}
