// The game table: lays out the seats and piles, animates every action for every
// player, and shows the scoring screens. It only draws state; the solo and online
// controllers own the rules.
import { currentPlayer, layoutCols, visibleScore, rankValue } from './rules.js';
import { makeCard, setCard } from './cards.js';
import { flyCard, clearFlights, announce, clearBanner, showKing, burstAt, confetti, sleep, reducedMotion } from './fx.js';
import { play, buzz } from './audio.js';
import { recordRound, recordGame, getProfile, rankFor } from './profile.js';

const $ = (id) => document.getElementById(id);
const LIVES = 4;
const rect = (el) => el?.getBoundingClientRect();
const isLive = (g) => g.phase === 'play' || g.phase === 'lastTurn';
const topOf = (g) => g.burnPile[g.burnPile.length - 1] || null;

export function livesHtml(lives) {
  let out = '';
  for (let i = 0; i < LIVES; i++) {
    out += `<svg class="life ${i < lives ? 'on' : ''}" viewBox="0 0 24 18"><path d="M2 15L1 3l6 5 5-7 5 7 6-5-1 12z"/><rect x="2" y="15.5" width="20" height="2.5" rx="1"/></svg>`;
  }
  return `<span class="lives" aria-label="${lives} lives">${out}</span>`;
}

export function avatarEl(info) {
  const el = document.createElement('span');
  el.className = 'avatar';
  el.style.setProperty('--h', info.hue ?? 42);
  el.textContent = info.icon || (info.name || '?').trim().charAt(0).toUpperCase() || '?';
  return el;
}

function columnInfo(cells, cols, c) {
  const a = cells[c], b = cells[c + cols];
  if (a.faceUp && b.faceUp) {
    return a.rank === b.rank ? { text: 'PAIR', pair: true } : { text: String(rankValue(a.rank) + rankValue(b.rank)) };
  }
  const known = a.faceUp ? a : b.faceUp ? b : null;
  return known ? { text: `${rankValue(known.rank)}+`, partial: true } : { text: '·', partial: true };
}
const isPair = (cells, cols, c) => cells[c].faceUp && cells[c + cols].faceUp && cells[c].rank === cells[c + cols].rank;

export function createTable({ onMove, onNextRound, onRematch, onHome, getSpeed, getHints }) {
  let view = null;        // the view currently on screen
  let shown = null;       // its game
  let structureKey = '';
  let seats = {};         // pid -> DOM handles
  let queue = [];
  let running = null;
  let generation = 0;
  let lastTick = 0;
  let celebrated = new Set();
  let peeking = false;

  const dur = (ms) => (reducedMotion() || document.hidden ? 0 : getSpeed() === 'instant' ? ms * 0.45 : ms);
  const who = (pid) => (pid === view.myId ? 'You' : view.names[pid]?.short || view.names[pid]?.name || '?');

  // ------------------------------------------------------------ structure
  const deckEl = $('pile-deck'), discardEl = $('pile-discard'), heldEl = $('held');
  const deckCard = makeCard('pile-card');
  const discardUnder = makeCard('pile-card under');
  const discardCard = makeCard('pile-card');
  const heldCard = makeCard('held-card');
  deckEl.querySelector('.pile-slot').append(deckCard);
  discardEl.querySelector('.pile-slot').append(discardUnder, discardCard);
  heldEl.querySelector('.pile-slot').append(heldCard);

  function makeGrid(container, cols, mine) {
    container.replaceChildren();
    container.style.setProperty('--cols', cols);
    return Array.from({ length: cols * 2 }, (_, i) => {
      const cell = document.createElement(mine ? 'button' : 'div');
      cell.className = 'cell';
      const card = makeCard();
      cell.appendChild(card);
      if (mine) {
        cell.type = 'button';
        cell.setAttribute('aria-label', `Card ${i + 1}`);
        const tag = document.createElement('span');
        tag.className = 'cell-tag';
        cell.appendChild(tag);
        cell.addEventListener('click', () => tapCell(i));
      }
      cell.style.setProperty('--i', i);
      container.appendChild(cell);
      return { cell, card };
    });
  }

  function build(v) {
    const cols = layoutCols(v.game.layout);
    const opponents = $('seats');
    opponents.replaceChildren();
    seats = {};
    const mineAt = v.order.indexOf(v.myId);
    // Seat opponents in turn order starting from the player after you.
    const ordered = [...v.order.slice(mineAt + 1), ...v.order.slice(0, Math.max(0, mineAt))];
    for (const pid of ordered) {
      const el = document.createElement('div');
      el.className = 'seat';
      el.innerHTML = `<div class="plate"><span class="plate-text"><span class="plate-name"></span><span class="plate-sub"></span></span><span class="plate-score"></span></div>
        <div class="grid mini"></div><div class="seat-held hidden"></div><div class="emote"></div>`;
      el.querySelector('.plate').prepend(avatarEl(v.names[pid] || {}));
      const held = makeCard('seat-held-card');
      el.querySelector('.seat-held').appendChild(held);
      opponents.appendChild(el);
      seats[pid] = { root: el, cells: makeGrid(el.querySelector('.grid'), cols, false), heldWrap: el.querySelector('.seat-held'), held };
    }
    const me = $('me');
    const chips = $('col-chips');
    chips.style.setProperty('--cols', cols);
    chips.innerHTML = '<span class="chip"></span>'.repeat(cols);
    const plate = $('my-plate');
    plate.replaceChildren(avatarEl(v.names[v.myId] || {}));
    plate.insertAdjacentHTML('beforeend', '<span class="plate-text"><span class="plate-name"></span><span class="plate-sub"></span></span><span class="plate-score"></span>');
    seats[v.myId] = { root: me, cells: makeGrid($('my-grid'), cols, true), chips: [...chips.children] };
    seats[v.myId].cells.forEach(({ cell }, i) => {
      // Hovering during the reveal shows which column you'd flip.
      const mark = (on) => [i % cols, (i % cols) + cols].forEach((j) => seats[v.myId].cells[j].cell.classList.toggle('col-hover', on));
      cell.addEventListener('pointerenter', () => mark(true));
      cell.addEventListener('pointerleave', () => mark(false));
    });
    fit();
  }

  // Card sizes are computed so the whole table always fits without scrolling.
  function fit() {
    if (!view) return;
    const screen = $('screen-game');
    const W = Math.min(screen.clientWidth || innerWidth, 1100);
    const H = screen.clientHeight || innerHeight;
    const cols = layoutCols(view.game.layout);
    const n = view.order.length - 1;
    const wide = W >= 700;
    const perRow = wide ? Math.min(n, 4) : Math.min(n, n <= 3 ? n : 4);
    const rows = Math.ceil(n / perRow);
    const gap = wide ? 12 : 7;
    // A phone on its side puts your hand beside the table instead of under it.
    const side = H < 520 && screen.clientWidth > H;
    screen.classList.toggle('side', side);
    const short = H < 720;
    const cw = Math.floor(Math.max(34, side
      ? Math.min((screen.clientWidth * 0.46 - (cols - 1) * gap) / cols, (H - 90) / 2 / 1.4, 110)
      : Math.min((W - 28 - (cols - 1) * gap) / cols, (H * (short ? 0.3 : 0.34)) / 2 / 1.4, 116)));
    const room = side ? screen.clientWidth * 0.5 : W;
    const byWidth = ((room - 16) / Math.max(1, perRow) - 22 - (cols - 1) * 3) / cols;
    const byHeight = (H * (side ? 0.24 : rows > 1 ? 0.22 : wide ? 0.19 : 0.15)) / rows / 2 / 1.4;
    const ow = Math.floor(Math.max(13, Math.min(byWidth, byHeight, wide ? 58 : 42)));
    const pw = Math.floor(Math.max(40, Math.min(cw * 1.08, (H * (side ? 0.2 : short ? 0.12 : 0.14)) / 1.4, 110)));
    screen.style.setProperty('--cw', `${cw}px`);
    screen.style.setProperty('--ow', `${ow}px`);
    screen.style.setProperty('--pw', `${pw}px`);
    screen.style.setProperty('--gap', `${gap}px`);
    screen.style.setProperty('--per-row', perRow);
    screen.classList.toggle('tight', (W - 16) / Math.max(1, perRow) < 150);
  }
  addEventListener('resize', fit);

  // ------------------------------------------------------------ drawing
  function paintCells(pid, game, hidden) {
    const seat = seats[pid];
    const player = game.players[pid];
    seat.cells.forEach(({ card }, i) => {
      const c = player.cells[i];
      setCard(card, !hidden && c?.faceUp ? c : null);
    });
  }

  function paintPlate(el, pid, game) {
    const p = game.players[pid];
    const info = view.names[pid] || {};
    el.querySelector('.plate-name').textContent = pid === view.myId ? 'You'
      : ($('screen-game').classList.contains('tight') && info.short) || info.name || '?';
    const sub = el.querySelector('.plate-sub');
    if (p.out) sub.textContent = 'Out of the game';
    else if (info.left) sub.textContent = 'Away — auto playing';
    else sub.innerHTML = livesHtml(p.lives);
    el.querySelector('.plate-score').textContent = visibleScore(p.cells, game.layout).total;
  }

  function paintPiles(game) {
    deckCard.classList.remove('up');
    $('deck-count').textContent = game.drawPile.length;
    deckEl.classList.toggle('empty', !game.drawPile.length);
    const pile = game.burnPile;
    discardEl.classList.toggle('empty', !pile.length);
    if (pile.length) setCard(discardCard, pile[pile.length - 1]);
    discardUnder.classList.toggle('hidden', pile.length < 2);
    if (pile.length > 1) setCard(discardUnder, pile[pile.length - 2]);
    discardCard.classList.toggle('hidden', !pile.length);
  }

  function paintHeld(game) {
    const pid = currentPlayer(game);
    const h = isLive(game) ? game.holding : null;
    const mine = pid === view.myId;
    heldEl.classList.toggle('show', !!h && mine);
    if (h && mine) {
      setCard(heldCard, h.card);
      $('held-label').textContent = h.from === 'burn' ? 'Swap it in' : 'You drew';
    }
    $('discard-btn').classList.toggle('hidden', !(h && mine && h.from === 'deck'));
    for (const id of view.order) {
      const seat = seats[id];
      if (id === view.myId || !seat) continue;
      const holding = !!h && pid === id;
      seat.heldWrap.classList.toggle('hidden', !holding);
      // A card drawn blind stays secret; one taken from the discard pile is public.
      if (holding) setCard(seat.held, h.from === 'burn' ? h.card : null);
    }
  }

  function paintControls(game) {
    const me = game.players[view.myId];
    const cols = layoutCols(game.layout);
    const turn = currentPlayer(game);
    const live = isLive(game);
    const mine = live && turn === view.myId && !me.out;
    const needReveal = mine && !game.revealed[view.myId];
    const canDraw = mine && !needReveal && !game.holding;
    const holding = mine && !!game.holding;

    const screen = $('screen-game');
    screen.classList.toggle('my-turn', mine);
    screen.classList.toggle('revealing', needReveal);
    screen.classList.toggle('holding', holding);
    screen.classList.toggle('ended', !live);

    deckEl.classList.toggle('ready', canDraw);
    deckEl.disabled = !canDraw;
    const canTake = canDraw && game.burnPile.length > 0;
    const canDiscard = holding && game.holding.from === 'deck';
    discardEl.classList.toggle('ready', canTake || canDiscard);
    discardEl.disabled = !(canTake || canDiscard);

    seats[view.myId].cells.forEach(({ cell }, i) => {
      const enabled = needReveal || holding;
      cell.disabled = !enabled;
      cell.classList.toggle('ready', enabled);
      const tag = cell.querySelector('.cell-tag');
      const hint = holding && getHints() ? swapHint(me.cells, cols, i, game.holding.card) : null;
      tag.textContent = hint?.text || '';
      tag.className = `cell-tag ${hint?.tone || ''}`;
    });

    for (const pid of view.order) {
      const seat = seats[pid];
      if (!seat) continue;
      seat.root.classList.toggle('active', live && turn === pid);
      seat.root.classList.toggle('out', game.players[pid].out);
      seat.root.classList.toggle('caller', game.caller === pid);
    }
    const chips = seats[view.myId].chips;
    chips.forEach((chip, c) => {
      const info = columnInfo(me.cells, cols, c);
      chip.textContent = info.text;
      chip.className = `chip ${info.pair ? 'pair' : ''} ${info.partial ? 'partial' : ''}`;
    });

    $('round-pill').textContent = `Round ${game.round}`;
    $('hint').textContent = hintText(game, me, turn);
    $('hint').classList.toggle('mine', mine);
  }

  // Only uses what you can see: it never looks under a face-down card.
  function swapHint(cells, cols, i, held) {
    const cell = cells[i];
    const partner = cells[i < cols ? i + cols : i - cols];
    if (partner.faceUp && partner.rank === held.rank) {
      return cell.faceUp && cell.rank === held.rank ? null : { text: 'PAIR', tone: 'pair' };
    }
    if (!cell.faceUp) return null;
    if (partner.faceUp && partner.rank === cell.rank) return { text: 'breaks pair', tone: 'bad' };
    const delta = rankValue(held.rank) - rankValue(cell.rank);
    if (!delta) return null;
    return delta < 0 ? { text: `−${-delta}`, tone: 'good' } : { text: `+${delta}`, tone: 'bad' };
  }

  function hintText(game, me, turn) {
    if (me.out) return 'You’re out — watching the rest of the game';
    if (!isLive(game)) return game.phase === 'gameOver' ? 'Game over' : 'Round over';
    const last = game.phase === 'lastTurn';
    if (turn !== view.myId) return `${view.names[turn]?.name || '?'} is playing…`;
    const tail = last ? ' · final turn!' : '';
    if (!game.revealed[view.myId]) return `Tap a column to flip it over${tail}`;
    if (!game.holding) return `Draw from the deck or take the discard${tail}`;
    if (game.holding.from === 'burn') return `Tap a card to replace it${tail}`;
    return `Swap it into your hand, or discard it${tail}`;
  }

  function paint(game, { dealing = false } = {}) {
    for (const pid of view.order) {
      if (!seats[pid]) continue;
      paintCells(pid, game, dealing);
      paintPlate(pid === view.myId ? $('my-plate') : seats[pid].root.querySelector('.plate'), pid, game);
    }
    paintPiles(game);
    paintHeld(game);
    paintControls(game);
  }

  // ------------------------------------------------------------ input
  function tapCell(i) {
    if (!view || running) return;
    const g = view.game;
    if (currentPlayer(g) !== view.myId || !isLive(g)) return;
    if (!g.revealed[view.myId]) { buzz(12); onMove({ type: 'revealColumn', col: i % layoutCols(g.layout) }); }
    else if (g.holding) { buzz(12); onMove({ type: 'swap', index: i }); }
  }
  function tapDeck() {
    if (!view || running) return;
    buzz(10);
    onMove({ type: 'draw', from: 'deck' });
  }
  function tapDiscard() {
    if (!view || running) return;
    const g = view.game;
    buzz(10);
    if (g.holding) onMove({ type: 'discard' });
    else onMove({ type: 'draw', from: 'burn' });
  }
  deckEl.addEventListener('click', tapDeck);
  discardEl.addEventListener('click', tapDiscard);
  $('discard-btn').addEventListener('click', tapDiscard);
  // Knocked out of a solo game: the obvious next step is a new one.
  const knockedOut = () => view.mode === 'solo' && view.game.players[view.myId].out && view.game.phase === 'roundEnd';
  $('results-peek').addEventListener('click', () => { if (knockedOut()) { onNextRound(); return; } peeking = true; $('results').classList.add('hidden'); $('results-back').classList.remove('hidden'); });
  $('results-back').addEventListener('click', () => { peeking = false; $('results').classList.remove('hidden'); $('results-back').classList.add('hidden'); });
  $('results-next').addEventListener('click', () => { if (view.game.phase === 'gameOver' || knockedOut()) onRematch(); else onNextRound(); });
  $('results-home').addEventListener('click', () => onHome());

  // ------------------------------------------------------------ animation
  async function animate(prev, game) {
    const gen = generation;
    const action = game.last || {};
    const pid = action.pid;
    const mine = pid === view.myId;
    const seat = seats[pid];
    const heldAt = () => (mine ? heldCard : seat.held);
    const hide = (el) => { el.style.visibility = 'hidden'; };
    const unhide = (el) => { el.style.visibility = ''; };
    const fly = (opts) => flyCard({ ...opts, duration: dur(opts.duration || 380) });

    if (action.type === 'deal') { await deal(game); return; }

    if (action.type === 'draw' && seat) {
      const from = rect(action.from === 'deck' ? deckCard : discardCard);
      paint(game);
      const target = heldAt();
      const taken = action.from === 'burn' ? game.holding?.card : null;
      play('draw');
      hide(target);
      await fly({ from, to: rect(target), card: taken, flipTo: mine && action.from === 'deck' ? game.holding?.card : undefined });
      unhide(target);
    } else if (action.type === 'discard' && seat) {
      const from = rect(heldAt());
      const card = topOf(game);
      const wasPublic = mine || prev.holding?.from === 'burn';
      const old = topOf(prev);
      paint(game);
      if (old) setCard(discardCard, old); else hide(discardCard);
      play('place');
      await fly({ from, to: rect(discardCard), card: wasPublic ? card : null, flipTo: wasPublic ? undefined : card });
      unhide(discardCard);
      paintPiles(game);
    } else if (action.type === 'swap' && seat) {
      const target = seat.cells[action.index].card;
      const oldCell = prev.players[pid].cells[action.index];
      const incoming = game.players[pid].cells[action.index];
      const removed = topOf(game);
      const wasPublic = mine || action.from === 'burn';
      const from = rect(heldAt());
      const cellRect = rect(target);
      const oldTop = action.from === 'burn' ? prev.burnPile[prev.burnPile.length - 1] : topOf(prev);
      paint(game);
      hide(target);
      if (oldTop) setCard(discardCard, oldTop); else hide(discardCard);
      play('place');
      await Promise.all([
        fly({ from, to: cellRect, card: wasPublic ? incoming : null, flipTo: wasPublic ? undefined : incoming }),
        fly({ from: cellRect, to: rect(discardCard), card: oldCell.faceUp ? oldCell : null, flipTo: oldCell.faceUp ? undefined : removed, delay: dur(90), duration: 420 }),
      ]);
      unhide(target);
      unhide(discardCard);
      paintPiles(game);
    } else {
      paint(game);
      if (action.type === 'reveal') { play('flip'); await sleep(dur(330)); }
    }
    if (gen !== generation) return;
    await effects(prev, game);
  }

  async function deal(game) {
    const gen = generation;
    celebrated = new Set();
    paint(game, { dealing: true });
    const order = view.order.filter((p) => !game.players[p].out);
    const cards = [];
    const count = game.players[order[0]].cells.length;
    for (let i = 0; i < count; i++) for (const p of order) cards.push(seats[p].cells[i].card);
    cards.forEach((c) => { c.style.visibility = 'hidden'; });
    announce(`Round ${game.round}`, 'Lowest hand wins', 'gold', 1300);
    const step = Math.min(55, 900 / cards.length);
    const from = rect(deckCard);
    await Promise.all(cards.map(async (card, i) => {
      await sleep(dur(i * step));
      if (gen !== generation) return;
      if (i % 2 === 0) play('deal');
      await flyCard({ from, to: rect(card), duration: dur(330), lift: 0.6 });
      card.style.visibility = '';
    }));
    cards.forEach((c) => { c.style.visibility = ''; });
    if (gen !== generation) return;
    paint(game);
    if (currentPlayer(game) === view.myId) { play('turn'); buzz([30, 40, 30]); }
  }

  async function effects(prev, game) {
    const cols = layoutCols(game.layout);
    let pause = 0;

    // New pairs light up.
    for (const pid of view.order) {
      for (let c = 0; c < cols; c++) {
        const cells = game.players[pid].cells;
        if (!seats[pid] || !isPair(cells, cols, c) || isPair(prev.players[pid].cells, cols, c)) continue;
        if (cells[c].id === prev.players[pid].cells[c].id && cells[c + cols].id === prev.players[pid].cells[c + cols].id && !isLive(prev)) continue;
        for (const j of [c, c + cols]) {
          const { cell } = seats[pid].cells[j];
          cell.classList.remove('matched');
          void cell.offsetWidth;
          cell.classList.add('matched');
          if (pid === view.myId) burstAt(cell, { count: 18 });
        }
        if (pid === view.myId) { play('pair'); buzz([15, 30, 45]); }
      }
    }

    // A King gets its big entrance the first time it is seen.
    const action = game.last || {};
    let king = null, title = '';
    if (action.type === 'draw' && action.from === 'deck' && action.pid === view.myId && game.holding?.card.rank === 'K') {
      king = game.holding.card; title = 'You drew a King!';
    } else {
      const top = topOf(game);
      if (top?.rank === 'K' && topOf(prev)?.id !== top.id) { king = top; title = 'A King on the pile!'; }
    }
    if (king && !celebrated.has(king.id)) {
      celebrated.add(king.id);
      play('king');
      showKing(king.suit, title);
      pause = 900;
    }

    if (game.caller && !prev.caller) {
      play('call');
      announce('Last turn!', game.caller === view.myId ? 'Your hand is complete' : `${who(game.caller)} turned every card`, 'red');
      pause = Math.max(pause, 700);
    } else if (isLive(game) && currentPlayer(prev) !== currentPlayer(game) && currentPlayer(game) === view.myId) {
      play('turn');
      buzz(35);
    }
    if (pause) await sleep(dur(pause));
  }

  // ------------------------------------------------------------ results
  function bankStats(game) {
    const me = game.players[view.myId];
    const key = `${game.gid || view.code}`;
    let xp = 0;
    const achievements = [];
    const add = (r) => { xp += r.xp; achievements.push(...r.achievements); };
    const score = game.lastRoundScores?.[view.myId];
    if (score !== undefined) {
      const cols = layoutCols(game.layout);
      add(recordRound(`${key}:${game.round}`, {
        score,
        kings: me.cells.filter((c) => c.rank === 'K').length,
        pairs: Array.from({ length: cols }, (_, c) => isPair(me.cells, cols, c)).filter(Boolean).length,
      }));
    }
    const survivor = view.order.find((p) => !game.players[p].out);
    if (game.phase === 'gameOver' || me.out) {
      add(recordGame(key, {
        won: survivor === view.myId, untouched: me.lives === LIVES,
        hardBots: view.mode === 'solo' && view.difficulty === 'hard',
      }));
    }
    return { xp, achievements };
  }

  let banked = { key: '', xp: 0, achievements: [] };

  function showResults(game, { fresh }) {
    const over = game.phase === 'gameOver';
    const key = `${game.gid}:${game.round}`;
    if (banked.key !== key) banked = { key, ...bankStats(game) };
    const survivor = view.order.find((p) => !game.players[p].out);
    const me = game.players[view.myId];
    const scores = game.lastRoundScores || {};
    const played = view.order.filter((p) => scores[p] !== undefined).sort((a, b) => scores[a] - scores[b]);
    const worst = Math.max(...played.map((p) => scores[p]));
    const best = Math.min(...played.map((p) => scores[p]));
    const cols = layoutCols(game.layout);
    const iLost = scores[view.myId] === worst;

    let title, sub;
    if (over) {
      title = survivor === view.myId ? 'Long live the King!' : survivor ? `${who(survivor)} takes the crown` : 'The throne stands empty';
      sub = survivor === view.myId ? 'You outlasted the whole court' : survivor ? 'Better luck next time' : 'Everyone fell in the same round';
    } else {
      title = scores[view.myId] === undefined ? `Round ${game.round}` : iLost ? 'You lose a crown' : scores[view.myId] === best ? 'Round is yours!' : 'You survive';
      sub = `Round ${game.round} · highest hand loses a life`;
    }
    const panel = $('results');
    panel.classList.toggle('over', over);
    panel.classList.toggle('won', over && survivor === view.myId);
    $('results-title').textContent = title;
    $('results-sub').textContent = sub;

    const rows = $('results-rows');
    rows.replaceChildren();
    played.forEach((pid, i) => {
      const p = game.players[pid];
      const row = document.createElement('div');
      row.className = `result-row ${scores[pid] === worst ? 'loser' : ''} ${pid === view.myId ? 'mine' : ''} ${over && pid === survivor ? 'champ' : ''}`;
      row.style.setProperty('--i', i);
      const columns = Array.from({ length: cols }, (_, c) => {
        const info = columnInfo(p.cells, cols, c);
        return `<span class="chip ${info.pair ? 'pair' : ''}">${info.pair ? '✓' : info.text}</span>`;
      }).join('');
      row.innerHTML = `<div class="result-who"><span class="result-name"></span>${livesHtml(p.lives)}<span class="result-cols">${columns}</span></div><span class="result-score">${scores[pid]}</span>`;
      row.querySelector('.result-name').textContent = who(pid);
      row.prepend(avatarEl(view.names[pid] || {}));
      rows.appendChild(row);
    });

    const prof = getProfile();
    const rank = rankFor(prof.xp);
    $('results-xp').innerHTML = `<div class="xp-line"><strong>${rank.name}</strong><span>+${banked.xp} XP${rank.next ? ` · ${rank.toNext} to ${rank.next}` : ''}</span></div>
      <div class="xp-bar"><i style="width:${Math.round(rank.progress * 100)}%"></i></div>
      ${banked.achievements.map((a) => `<div class="unlock">🏅 <b>${a.name}</b> — ${a.desc}</div>`).join('')}`;

    const next = $('results-next');
    next.textContent = over ? (view.mode === 'solo' ? 'Play again' : 'Rematch') : knockedOut() ? 'Play again' : 'Next round';
    $('results-peek').textContent = knockedOut() ? 'Watch the finish' : 'See the table';
    next.classList.toggle('hidden', !view.canAdvance);
    $('results-wait').classList.toggle('hidden', view.canAdvance);
    $('results-home').textContent = over || me.out ? 'Back to menu' : 'Quit game';

    if (!peeking) panel.classList.remove('hidden');
    $('results-back').classList.toggle('hidden', !peeking);
    if (!fresh) return;
    if (over && survivor === view.myId) { play('win'); confetti(220); buzz([60, 40, 60, 40, 160]); }
    else if (over) play('lose');
    else if (iLost) { play('life'); buzz(120); }
    else play('coin');
  }

  function hideResults() {
    peeking = false;
    $('results').classList.add('hidden');
    $('results-back').classList.add('hidden');
  }

  // ------------------------------------------------------------ queue
  async function drain() {
    const gen = generation;
    while (queue.length && gen === generation) {
      const next = queue.shift();
      const g = next.game;
      const key = `${next.code || 'solo'}|${g.gid}|${next.order.join()}|${g.layout}`;
      const fresh = key !== structureKey;
      const prev = fresh ? null : shown;
      view = next;
      if (fresh) { structureKey = key; hideResults(); build(next); }
      shown = g;
      const ended = !isLive(g);
      if (!ended) hideResults();

      const stepped = prev && g.seq === prev.seq + 1;
      // If updates are piling up (a background tab, say) skip straight ahead.
      if (queue.length > 2) paint(g);
      else if (stepped) await animate(prev, g);
      else if (fresh && g.last?.type === 'deal') await deal(g);
      else paint(g);
      if (gen !== generation) return;
      paintControls(g);

      if (ended) {
        const justEnded = !!prev && isLive(prev);
        if (justEnded) { clearBanner(); await sleep(reducedMotion() ? 600 : 1700); }
        if (gen !== generation) return;
        showResults(g, { fresh: justEnded });
      }
    }
  }

  return {
    update(v) {
      queue.push(v);
      if (running) return;
      const mine = drain().catch((err) => console.error(err)).finally(() => {
        if (running !== mine) return;
        running = null;
        if (queue.length) this.update(queue.pop());
      });
      running = mine;
    },
    /** Resolves once everything queued has finished animating. */
    async idle() { while (running) await running; },
    busy: () => !!running,
    tickClock() {
      const el = $('timer');
      const ms = view?.remaining?.();
      if (ms === null || ms === undefined) { el.classList.add('hidden'); return; }
      const secs = Math.max(0, Math.ceil(ms / 1000));
      const mine = currentPlayer(view.game) === view.myId;
      el.classList.remove('hidden');
      el.classList.toggle('mine', mine);
      el.classList.toggle('urgent', mine && secs <= 5);
      el.style.setProperty('--p', Math.max(0, Math.min(1, ms / (view.turnSeconds * 1000))));
      el.textContent = secs;
      if (mine && secs <= 5 && secs > 0 && secs !== lastTick) play('tick');
      lastTick = secs;
    },
    emote(pid, text) {
      const host = pid === view?.myId ? $('me') : seats[pid]?.root;
      if (!host) return;
      const bubble = host.querySelector('.emote');
      bubble.textContent = text;
      bubble.classList.remove('show');
      void bubble.offsetWidth;
      bubble.classList.add('show');
    },
    reset() {
      generation++;
      queue = [];
      running = null;
      view = shown = null;
      structureKey = '';
      banked = { key: '', xp: 0, achievements: [] };
      hideResults();
      clearFlights();
      clearBanner();
      $('timer').classList.add('hidden');
    },
    fit,
  };
}
