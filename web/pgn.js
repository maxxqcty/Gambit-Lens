// Export a game as PGN, the text format every chess site and app can import.
// Pure logic, tested in grading.test.mjs.

// The PGN result for a finished (or unfinished) game. `result` is the engine's code:
// 0 ongoing, 1 checkmate (the side to move has lost), 2 stalemate, 3-5 other draws.
export function resultTag({ result, sideToMove }) {
  if (result === 0) return '*';
  if (result === 1) return sideToMove === 'b' ? '1-0' : '0-1';
  return '1/2-1/2';
}

const pad = (n) => String(n).padStart(2, '0');

// entries: [{side: 'w'|'b', san}]. humanWhite: whether you played White. result: '1-0' | '0-1' | '1/2-1/2' | '*'.
export function buildPgn({ entries, humanWhite, result, date = new Date(), event = 'Game against the Chess Engine' }) {
  const headers = [
    ['Event', event],
    ['Site', 'Chess Engine (browser)'],
    ['Date', `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`],
    ['White', humanWhite ? 'You' : 'Chess Engine'],
    ['Black', humanWhite ? 'Chess Engine' : 'You'],
    ['Result', result],
  ].map(([k, v]) => `[${k} "${v}"]`);

  // "1. e4 e5 2. Nf3 ..." then the result, wrapped at 80 columns.
  const tokens = [];
  entries.forEach((e, i) => {
    if (e.side === 'w') tokens.push(`${Math.floor(i / 2) + 1}.`);
    else if (i === 0) tokens.push('1...');                 // a game that starts with Black's move
    tokens.push(e.san);
  });
  tokens.push(result);
  const lines = [];
  let line = '';
  for (const t of tokens) {
    if (line && line.length + 1 + t.length > 80) { lines.push(line); line = t; }
    else line = line ? `${line} ${t}` : t;
  }
  lines.push(line);
  return `${headers.join('\n')}\n\n${lines.join('\n')}\n`;
}
