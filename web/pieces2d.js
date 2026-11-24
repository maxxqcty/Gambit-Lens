// The 2D piece set: six original vector pieces, drawn once into a hidden SVG "sprite" and reused everywhere
// (the flat board, captured pieces). Each shape only has outlines; the colours come from CSS, so the same shapes
// serve White and Black. Coordinates are on a 45 x 45 grid, base at the bottom.
const SHAPES = {
  p: `<circle cx="22.5" cy="12.5" r="5.2"/>
      <path d="M17 33.5c0-6.2 2.6-9.3 4-11.4h3c1.4 2.1 4 5.2 4 11.4z"/>
      <rect x="16.6" y="18.6" width="11.8" height="3.4" rx="1.7"/>`,
  r: `<path d="M15.2 33.5l1.1-13.3h12.4l1.1 13.3z"/>
      <path d="M13.8 18.4V9.6h3.7v3h3v-3h4v3h3v-3h3.7v8.8z"/>
      <rect x="13" y="17.6" width="19" height="3" rx="1.5"/>
      <path class="ln" d="M16.4 26.5h12.2"/>`,
  n: `<path d="M14.5 33.5c-.3-6.8 3.4-10.2 7.2-13.4l-5.3 1.7c-1.6.5-3.2-.1-3.9-1.5l-.8-1.6c-.5-1-.2-2.2.7-2.9l7.4-6.2.7-3.9 3.2 2.6c7.4 1.1 12 7.2 11.5 16.2l-.4 9z"/>
      <circle class="eye" cx="19.6" cy="13.6" r="1.25"/>
      <path class="ln" d="M24.6 10.2c3.6 1.6 6.4 5.5 6.6 10.7"/>`,
  b: `<path d="M16.6 33.5c0-5.4 2.2-8.5 3.6-11h4.6c1.4 2.5 3.6 5.6 3.6 11z"/>
      <path d="M22.5 7.4c4.3 2.6 6.8 6.4 6.8 9.8a6.8 6.8 0 0 1-13.6 0c0-3.4 2.5-7.2 6.8-9.8z"/>
      <circle cx="22.5" cy="6" r="2"/>
      <rect x="15.8" y="21" width="13.4" height="3" rx="1.5"/>
      <path class="ln" d="M24.6 11.4l-3.8 4.8"/>`,
  q: `<path d="M15.6 33.5c0-5.3 3-10.2 3.6-13.4h6.6c.6 3.2 3.6 8.1 3.6 13.4z"/>
      <path d="M13.4 20.6l-2.6-9.6 5.6 5 2.6-8.4 3.5 7.5 3.5-7.5 2.6 8.4 5.6-5-2.6 9.6z"/>
      <circle cx="10.6" cy="10" r="1.9"/><circle cx="16.4" cy="7.2" r="1.9"/><circle cx="22.5" cy="6.4" r="1.9"/>
      <circle cx="28.6" cy="7.2" r="1.9"/><circle cx="34.4" cy="10" r="1.9"/>
      <rect x="13.6" y="19.4" width="17.8" height="3" rx="1.5"/>`,
  k: `<path d="M15.6 33.5c0-5.3 3-10.2 3.6-13.4h6.6c.6 3.2 3.6 8.1 3.6 13.4z"/>
      <path d="M13.6 20.4c-1.2-5.2 2-8.6 5.2-8.6h7.4c3.2 0 6.4 3.4 5.2 8.6z"/>
      <path d="M21.1 3h2.8v2.9h2.9v2.8h-2.9v3.1h-2.8V8.7h-2.9V5.9h2.9z"/>
      <rect x="13.6" y="19.4" width="17.8" height="3" rx="1.5"/>`,
};
const BASE = '<rect x="10.8" y="33" width="23.4" height="5" rx="2.5"/>';

// Adds the sprite to the page once.
export function installPieceSprite(doc = document) {
  if (doc.getElementById('piece-sprite')) return;
  const symbols = Object.entries(SHAPES)
    .map(([t, body]) => `<symbol id="pc-${t}" viewBox="0 0 45 45">${BASE}${body}</symbol>`)
    .join('');
  const holder = doc.createElement('div');
  holder.innerHTML = `<svg id="piece-sprite" xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true">${symbols}</svg>`;
  doc.body.prepend(holder.firstChild);
}

// Markup for one piece: 'P' (white pawn) ... 'k' (black king).
export function pieceSvg(p) {
  const white = p === p.toUpperCase();
  return `<svg class="pc ${white ? 'pc-w' : 'pc-b'}" viewBox="0 0 45 45" aria-hidden="true"><use href="#pc-${p.toLowerCase()}"/></svg>`;
}
