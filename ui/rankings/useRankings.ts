import { useEffect, useState } from '@shared/stash';
import type { Kind } from '../model';
import { readRank, type Placement } from './ranks';

export function useRankings(kind: Kind, item: string) {
  const [placement, setPlacement] = useState<Placement>();
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt((n) => n + 1);

  useEffect(() => {
    const visible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailure('');
    readRank({ kind, item }, signal)
      .then((next) => {
        if (!signal.aborted) setPlacement(next.tiers?.length ? next : undefined);
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.warn('[Tier Maker] Rank unavailable', error);
        setFailure('Could not refresh rankings.');
      });
    return () => controller.abort();
  }, [kind, item, attempt]);

  return { placement, failure, refresh };
}
