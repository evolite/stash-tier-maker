import { gql } from '../requests';

// IDs of local Stash records.
export type ArtSubject = {
  kind: 'performer' | 'studio' | 'tag';
  id: string;
  name?: string;
};
type ArtRecord = { id: string; name: string; image_path?: string };

export function artKey(x: ArtSubject) {
  return x.kind + '|' + x.id;
}

export function uniqueSubjects(items: ArtSubject[]) {
  const seen = new Set<string>();
  return items.filter((x) => {
    const key = artKey(x);
    if (!x.id || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function artUrl(value?: string) {
  if (!value) return '';
  try {
    const u = new URL(value, window.location.href);
    return u.origin === window.location.origin && u.searchParams.get('default') !== 'true' ? u.href : '';
  } catch {
    return '';
  }
}

export async function lookupArt(group: ArtSubject[]): Promise<Map<string, ArtRecord>> {
  const { kind } = group[0];
  const type = kind[0].toUpperCase() + kind.slice(1);
  const ids = [...new Set(group.map((x) => x.id))];
  let matches;
  try {
    ({ matches } = await gql(
      `query($ids:[ID!]!){ matches:find${type}s(ids:$ids){rows:${kind}s{id name image_path}}}`,
      {
        ids,
      },
    ));
  } catch (e: any) {
    // A stale local ID can cause the entire GraphQL field to fail.
    if (group.length > 1 && /not found|no rows|missing|does not exist/i.test(e.message)) {
      const half = Math.floor(group.length / 2);
      // Isolate a missing record without losing the rest of the batch.
      const recover = (part: ArtSubject[]) => lookupArt(part).catch(() => new Map<string, ArtRecord>());
      return new Map([...(await recover(group.slice(0, half))), ...(await recover(group.slice(half)))]);
    }
    throw e;
  }
  return new Map(matches.rows.filter(Boolean).map((row: ArtRecord) => [artKey({ kind, id: row.id }), row]));
}

// Both panes share pending lookups. Keep a bounded, short-lived URL cache,
// not a second copy of the user's images.
export const artCache = new Map<string, { record?: ArtRecord; until: number }>();
const artWaiting = new Map<string, { item: ArtSubject; listeners: Set<() => void>; started: boolean }>();
let artJobs = 0,
  artScheduled = false;
function pumpArt() {
  artScheduled = false;
  const jobs = new Map<string, ArtSubject[]>();
  for (const value of artWaiting.values()) {
    if (value.started) continue;
    const x = value.item,
      type = x.kind;
    if (!jobs.has(type)) {
      if (jobs.size + artJobs >= 3) continue;
      jobs.set(type, []);
    }
    const group = jobs.get(type)!;
    if (group.length === 60) continue;
    group.push(x);
    value.started = true;
  }
  for (const group of jobs.values()) {
    artJobs++;
    lookupArt(group)
      .catch((): null => null)
      .then((result) => {
        const notify = new Set<() => void>();
        for (const item of group) {
          const key = artKey(item);
          artCache.set(key, { record: result?.get(key), until: Date.now() + (result ? 300000 : 10000) });
          artWaiting.get(key)?.listeners.forEach((f) => notify.add(f));
          artWaiting.delete(key);
        }
        while (artCache.size > 4000) artCache.delete(artCache.keys().next().value!);
        artJobs--;
        notify.forEach((f) => f());
        if (artWaiting.size) pumpArt();
      });
  }
}

export function requestArt(subjects: ArtSubject[], notify: () => void) {
  const pending: string[] = [];
  for (const item of subjects) {
    const key = artKey(item);
    if ((artCache.get(key)?.until || 0) > Date.now()) continue;
    if (!artWaiting.has(key)) artWaiting.set(key, { item, listeners: new Set(), started: false });
    artWaiting.get(key)!.listeners.add(notify);
    pending.push(key);
  }
  if (pending.length && !artScheduled) {
    artScheduled = true;
    queueMicrotask(pumpArt);
  }
  return () => {
    for (const key of pending) {
      const job = artWaiting.get(key);
      job?.listeners.delete(notify);
      if (job && !job.started && !job.listeners.size) artWaiting.delete(key);
    }
  };
}
