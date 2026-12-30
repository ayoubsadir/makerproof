// Append-only journal of a piece. Each line carries a seal computed from the previous one,
// so a line cannot be changed, inserted or dropped later without breaking the chain.
import { sha256 } from './photo.js';

const seal = (prev, e) => sha256([prev, e.n, e.at, e.op, e.sha, e.kind].join('|'));

export async function write(piece, entry) {
  const j = piece.journal ||= [];
  const e = { n: j.length + 1, ...entry };
  e.seal = await seal(j.length ? j[j.length - 1].seal : '', e);
  j.push(e);
  return e;
}

export const lastSeal = piece => piece.journal?.length ? piece.journal[piece.journal.length - 1].seal : '';
export const removedCount = piece => (piece.journal || []).filter(e => e.op === 'remove').length;

// 0 when the chain is intact, otherwise the number of the first broken line.
export async function broken(piece) {
  let prev = '';
  for (const e of piece.journal || []) {
    if (await seal(prev, e) !== e.seal) return e.n;
    prev = e.seal;
  }
  return 0;
}
