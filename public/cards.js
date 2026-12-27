// Card faces drawn as SVG so they stay razor sharp at every size, from a tiny
// opponent card to the full-screen King.
export const KING_ART = { S: 'kingart/S.jpg', H: 'kingart/H.jpg', D: 'kingart/D.jpg', C: 'kingart/C.jpg' };

const SUIT_PATH = {
  H: 'M0 40C-30 17-46 2-46-17C-46-33-35-42-23-42C-11-42-3-34 0-25C3-34 11-42 23-42C35-42 46-33 46-17C46 2 30 17 0 40Z',
  D: 'M0-46C11-28 23-14 37 0C23 14 11 28 0 46C-11 28-23 14-37 0C-23-14-11-28 0-46Z',
  S: 'M0-45C24-21 45-7 45 13C45 27 35 35 23 35C15 35 8 31 3 24C4 34 7 40 14 46L-14 46C-7 40-4 34-3 24C-8 31-15 35-23 35C-35 35-45 27-45 13C-45-7-24-21 0-45Z',
  C: 'M0-44a20 20 0 0 1 15 33a20 20 0 1 1-12 34C4 33 7 40 14 46L-14 46C-7 40-4 33-3 23a20 20 0 1 1-12-34a20 20 0 0 1 15-33Z',
};
export const SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const isRed = (suit) => suit === 'H' || suit === 'D';
const INK = { S: '#17161c', C: '#17161c', H: '#b3122f', D: '#b3122f' };

export function suitSvg(suit, x, y, size, fill = INK[suit], flip = false) {
  const k = size / 92;
  return `<path transform="translate(${x} ${y}) scale(${k})${flip ? ' rotate(180)' : ''}" d="${SUIT_PATH[suit]}" fill="${fill}"/>`;
}

// Standard pip positions: [x, y] on a 100x140 card.
const L = 34, M = 50, R = 66;
const PIPS = {
  2: [[M, 32], [M, 108]],
  3: [[M, 32], [M, 70], [M, 108]],
  4: [[L, 32], [R, 32], [L, 108], [R, 108]],
  5: [[L, 32], [R, 32], [M, 70], [L, 108], [R, 108]],
  6: [[L, 32], [R, 32], [L, 70], [R, 70], [L, 108], [R, 108]],
  7: [[L, 32], [R, 32], [M, 51], [L, 70], [R, 70], [L, 108], [R, 108]],
  8: [[L, 32], [R, 32], [M, 51], [L, 70], [R, 70], [M, 89], [L, 108], [R, 108]],
  9: [[L, 30], [R, 30], [L, 56], [R, 56], [M, 70], [L, 84], [R, 84], [L, 110], [R, 110]],
  10: [[L, 30], [R, 30], [M, 43], [L, 56], [R, 56], [L, 84], [R, 84], [M, 97], [L, 110], [R, 110]],
};

// Heraldic emblems for the Jack (helm and crossed halberds) and Queen (tiara and rose).
function courtPanel(rank, suit) {
  const accent = isRed(suit) ? '#8e0f27' : '#1c2450';
  const gold = '#c79a3b';
  const lite = '#f1d488';
  const emblem = rank === 'J'
    ? `<g stroke="${gold}" stroke-width="2.4" stroke-linecap="round"><path d="M31 103L69 40M69 103L31 40"/></g>
       <path d="M27 42q-3-12 8-12q-1 9 4 13zM73 42q3-12-8-12q1 9-4 13z" fill="${lite}"/>
       <path d="M50 37c-13 0-19 10-19 23v24l12 9h14l12-9V60c0-13-6-23-19-23z" fill="${lite}" stroke="${gold}" stroke-width="1.6"/>
       <path d="M35 62h30v7H54v18h-8V69H35z" fill="${accent}"/>
       <path d="M50 37c-1-9 6-15 15-13c-6 2-8 6-8 14" fill="${gold}"/>`
    : `<path d="M27 66L25 39l13 13l12-21l12 21l13-13l-2 27z" fill="${lite}" stroke="${gold}" stroke-width="1.6" stroke-linejoin="round"/>
       <rect x="27" y="66" width="46" height="7" rx="2" fill="${gold}"/>
       <g fill="${lite}"><circle cx="25" cy="37" r="3"/><circle cx="50" cy="29" r="3.4"/><circle cx="75" cy="37" r="3"/></g>
       <circle cx="50" cy="94" r="14" fill="${isRed(suit) ? '#f0b8b0' : '#cfd6f4'}"/>
       <path d="M50 88c5-2 9 3 6 7c-2 4-10 4-12-1c-1-5 5-11 12-9c7 3 8 11 3 16c-6 6-17 4-19-4" fill="none" stroke="${accent}" stroke-width="2.2" stroke-linecap="round"/>
       <path d="M36 102q-10-1-12 9q10 2 14-6zM64 102q10-1 12 9q-10 2-14-6z" fill="${gold}"/>`;
  return `<rect x="21" y="17" width="58" height="106" rx="5" fill="${accent}"/>
    <rect x="23.5" y="19.5" width="53" height="101" rx="3.5" fill="none" stroke="${gold}" stroke-width="1.2"/>
    <g transform="translate(50 70) scale(.93) translate(-50 -70)">${emblem}</g>
    ${suitSvg(suit, 50, 113, 9, lite)}`;
}

function corner(rank, suit) {
  const ten = rank === '10';
  return `<text x="${ten ? 12.5 : 12}" y="22" text-anchor="middle" font-size="${ten ? 19 : 22}" ${ten ? 'letter-spacing="-1.6"' : ''} fill="${INK[suit]}" class="rk">${rank}</text>${suitSvg(suit, 12, 32.5, 13)}`;
}

const faceCache = new Map();

/** Full card face for the given card, as an HTML string. */
export function faceHtml({ rank, suit }) {
  const key = rank + suit;
  let html = faceCache.get(key);
  if (html) return html;
  if (rank === 'K') {
    html = `<img class="king-img" src="${KING_ART[suit]}" alt="King of ${suit}" draggable="false">`;
  } else {
    let middle = '';
    if (rank === 'A') {
      middle = `<circle cx="50" cy="70" r="31" fill="none" stroke="#c79a3b" stroke-width="1"/>
        <circle cx="50" cy="70" r="27.5" fill="none" stroke="#c79a3b" stroke-width=".5" stroke-dasharray="1.5 2.5"/>
        ${suitSvg(suit, 50, 70, 38)}`;
    } else if (rank === 'J' || rank === 'Q') {
      middle = courtPanel(rank, suit);
    } else {
      const size = Number(rank) > 6 ? 17 : 20;
      middle = PIPS[rank].map(([x, y]) => suitSvg(suit, x, y, size, INK[suit], y > 70)).join('');
    }
    html = `<svg viewBox="0 0 100 140" aria-label="${rank} of ${suit}">
      <g class="full">${middle}${corner(rank, suit)}<g transform="rotate(180 50 70)">${corner(rank, suit)}</g></g>
      <g class="compact"><text x="50" y="66" text-anchor="middle" font-size="${rank === '10' ? 54 : 62}" fill="${INK[suit]}" class="rk">${rank}</text>${suitSvg(suit, 50, 102, 46)}</g>
    </svg>`;
  }
  faceCache.set(key, html);
  return html;
}

/** A card element with a back and a face, flipped by toggling the `up` class. */
export function makeCard(extraClass = '') {
  const el = document.createElement('div');
  el.className = `card ${extraClass}`;
  el.innerHTML = '<div class="card-inner"><div class="card-back"></div><div class="card-face"></div></div>';
  return el;
}

/** Show `card` on the element (face up), or its back when `card` is null. */
export function setCard(el, card) {
  const face = el.querySelector('.card-face');
  if (card) {
    const key = card.rank + card.suit;
    if (face.dataset.key !== key) {
      face.dataset.key = key;
      face.innerHTML = faceHtml(card);
    }
    el.classList.toggle('is-king', card.rank === 'K');
    el.classList.add('up');
  } else {
    // Keep the old face in place so it's still there while the card flips back.
    el.classList.remove('up', 'is-king');
  }
}
