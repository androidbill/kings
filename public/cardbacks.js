function drawn(top, bottom, ink, emblem) {
  const lattice = Array.from({ length: 9 }, (_, i) => `M${i * 25 - 100} 0l200 280M${i * 25 + 100} 0l-200 280`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 280"><defs><radialGradient id="g" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></radialGradient></defs>`
    + `<rect width="200" height="280" fill="url(#g)"/><path d="${lattice}" stroke="${ink}" stroke-opacity=".16" fill="none"/>`
    + `<rect x="12" y="12" width="176" height="256" rx="10" fill="none" stroke="${ink}" stroke-width="3"/><rect x="20" y="20" width="160" height="240" rx="7" fill="none" stroke="${ink}" stroke-opacity=".5"/>`
    + `<circle cx="100" cy="140" r="50" fill="${bottom}" stroke="${ink}" stroke-width="3"/><text x="100" y="163" font-size="64" text-anchor="middle" fill="${ink}" font-family="serif">${emblem}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const CARD_BACKS = [
  { id: 'crown', name: 'Royal Crown', file: 'cardbacks/crown.jpg' },
  { id: 'compass', name: 'Star Compass', file: 'cardbacks/compass.jpg' },
  { id: 'shell', name: 'Pearl Shell', file: 'cardbacks/shell.jpg' },
  { id: 'leaf', name: 'Moonlit Leaf', file: 'cardbacks/leaf.jpg' },
  { id: 'crystal', name: 'Cosmic Crystal', file: 'cardbacks/crystal.jpg' },
  // Earned backs are drawn here rather than shipped as images.
  { id: 'obsidian', name: 'Obsidian', file: drawn('#2a2a33', '#08080b', '#c9ccd6', '♠'), lock: { xp: 300 } },
  { id: 'rose', name: 'Rose Court', file: drawn('#7a1233', '#2c0612', '#ffc2cf', '♥'), lock: { rung: 2 } },
  { id: 'sapphire', name: 'Sapphire', file: drawn('#12408a', '#061434', '#a9d4ff', '♦'), lock: { daily: 2 } },
  { id: 'sovereign', name: 'Sovereign', file: drawn('#8a6212', '#231603', '#fff1c1', '♛'), lock: { rung: 8 } },
];

export function cardBackById(id) {
  return CARD_BACKS.find((b) => b.id === id) || CARD_BACKS[0];
}
