import { rpc } from '../api';
import type { Kind, Tier } from '../model';
import { matching } from '../views/matching';

export type Subject = { kind: Kind; item: string };
// One list holding the item. All has no name.
export type ListRank = {
  id: string;
  tier: string;
  rank: number;
  population: number;
  name?: string;
  folder?: string;
};
export type Placement = {
  rev: number;
  tiers: Tier[];
  lists: ListRank[];
  choices: { id: string; name: string; filters?: any; rest?: boolean }[];
};

async function listMatches({ kind, item }: Subject, filters: any, signal: AbortSignal) {
  if (!filters || !Object.keys(filters).length) return true;
  // Only scenes can be narrowed to one ID in the query itself.
  const only: any = { id: { modifier: 'EQUALS', value: Number(item) } };
  if (filters.base && Object.keys(filters.base).length) only.AND = filters.base;
  const narrowed = kind === 'scenes' ? { ...filters, base: only } : filters;
  try {
    return (await matching(kind, narrowed, signal)).ids.has(item);
  } catch (e) {
    if (signal.aborted) throw e;
    return true; // A list that cannot be checked stays available.
  }
}

export async function readRank(subject: Subject, signal: AbortSignal): Promise<Placement> {
  const placement: Placement = await rpc({ op: 'rankContext', ...subject }, signal);
  const choices = placement.choices || [];
  const lists = choices.filter((x) => !x.rest);
  const matches = await Promise.all(lists.map((x) => listMatches(subject, x.filters, signal)));
  const matching = lists.filter((_, i) => matches[i]);
  // Unsorted is for what no other list takes.
  return { ...placement, choices: matching.length ? matching : choices.filter((x) => x.rest) };
}
