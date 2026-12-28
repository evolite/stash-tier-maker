// Tiers keep their own bands, so an edit only touches the tiers beside it.
import { type Tier, uid } from '../model';

export const bandTop = (tiers: Tier[], i: number) => (i ? tiers[i - 1].low : 100);

const copy = (tier: Tier, low: number): Tier => ({
  id: uid(),
  name: tier.name + '+',
  color: tier.color,
  low,
});

// Above the top tier the two halve its band. Between two tiers, the pair's
// range is split three ways.
export function addTier(tiers: Tier[], i: number): Tier[] {
  const next = tiers.slice();
  if (!i) {
    next.unshift(copy(tiers[0], Math.round((tiers[0].low + 100) / 2)));
    return next;
  }
  const floor = tiers[i].low;
  const third = (bandTop(tiers, i - 1) - floor) / 3;
  next[i - 1] = { ...tiers[i - 1], low: Math.round(floor + 2 * third) };
  next.splice(i, 0, copy(tiers[i], Math.round(floor + third)));
  return next;
}

// A new bottom tier takes the room under the floor, or half of the bottom band
// once the floor is at zero.
export function addBelow(tiers: Tier[]): Tier[] {
  const next = tiers.slice();
  const i = tiers.length - 1;
  const { low } = tiers[i];
  const top = bandTop(tiers, i);
  if (!low) next[i] = { ...tiers[i], low: Math.round(top / 2) };
  next.push({ ...copy(tiers[i], Math.max(0, low - (top - low))), name: tiers[i].name + '-' });
  return next;
}

// The neighbors share a middle tier's band; either end just gives its band up.
export function removeTier(tiers: Tier[], i: number): Tier[] {
  const next = tiers.slice();
  if (i && i < tiers.length - 1)
    next[i - 1] = { ...tiers[i - 1], low: Math.round((bandTop(tiers, i) + tiers[i].low) / 2) };
  next.splice(i, 1);
  return next;
}

// Bands belong to positions: a moved tier takes the band of where it lands.
export function swapTiers(tiers: Tier[], i: number, j: number): Tier[] {
  return tiers.map((_, k) => ({ ...tiers[k === i ? j : k === j ? i : k], low: tiers[k].low }));
}
