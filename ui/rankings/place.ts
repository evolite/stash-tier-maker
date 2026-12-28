import { rpc } from '../api';
import { label } from '../model';
import { writeRatings } from '../ratings/changes';
import type { Placement, Subject } from './ranks';

export type DetailItem = Subject & { rating100: number | null };

export async function placeFromDetail(
  { kind, item, rating100 }: DetailItem,
  placement: Placement,
  view: string,
  tier: string | null,
) {
  const { rev, score } = await rpc({ op: 'setTier', kind, item, view, tier, rev: placement.rev });
  if (!tier || rev === placement.rev) return {};

  // Only this item gets its new score. Its neighbors shift too, and rewriting
  // them stays an explicit action in Review ratings.
  if (!Number.isInteger(score) || rating100 === undefined)
    return { warning: 'Tier saved. Reload the page to check the Stash rating.' };

  const change = { id: item, old: rating100, value: score, title: label(kind) };
  const result = await writeRatings(kind, { rev }, [change]);
  if (result.saved || result.unchanged) return { value: score };
  const warning = result.conflicts
    ? 'Tier saved. The Stash rating changed elsewhere. Reload to see the latest rating.'
    : 'Tier saved. Could not confirm the Stash rating. Check it in Review ratings.';
  return { warning };
}
