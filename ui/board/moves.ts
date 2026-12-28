import { type Move, type Rows, type Tier } from '../model';
import { bandTop } from './bands';

// A list's score as a Stash rating100, matching the server: the item at `index`
// of `count` in tier `level` falls that far down the tier's band.
export function listScore(tiers: Tier[], level: number, index: number, count: number) {
  const { low } = tiers[level];
  const within = (count - index - 0.5) / count;
  return Math.max(1, Math.round(low + within * (bandTop(tiers, level) - low) + 1e-9));
}

export function moveRows(source: Rows, m: Move) {
  const rows = { ...source };
  for (const tier in rows) {
    const index = rows[tier].indexOf(m.item);
    if (index < 0) continue;
    rows[tier] = rows[tier].slice();
    rows[tier].splice(index, 1);
    break;
  }
  if (m.tier) {
    const ids = rows[m.tier] === source[m.tier] ? rows[m.tier].slice() : rows[m.tier];
    const i = m.anchor ? ids.indexOf(m.anchor) : -1;
    ids.splice(i < 0 ? ids.length : i + Number(!!m.after), 0, m.item);
    rows[m.tier] = ids;
  }
  return rows;
}
