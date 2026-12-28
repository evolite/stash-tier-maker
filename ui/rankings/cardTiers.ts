import { rpc } from '../api';
import type { CardStanding, Kind, Standing } from '../model';

type Card = { id: string; show: (standing: CardStanding) => void };

// Coalesce cards from the same render. Keep subscriptions only while the
// cards are mounted, with no board snapshot or cross-page cache.
export function cardTiers(kind: Kind) {
  const active = new Set<Card>();
  const pending = new Set<Card>();
  let request: AbortController | undefined;

  async function flush() {
    if (request || !pending.size) return;
    const batch = new Map<string, Card[]>();
    for (const card of pending) {
      if (!batch.has(card.id)) batch.set(card.id, []);
      batch.get(card.id).push(card);
      pending.delete(card);
      if (batch.size === 500) break;
    }

    const controller = new AbortController();
    request = controller;
    try {
      const { ranked, cards: found }: { ranked: boolean; cards: Record<string, Standing> } = await rpc(
        { op: 'cardTiers', kind, ids: [...batch.keys()] },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      for (const [id, cards] of batch) {
        const standing = found[id] ?? (ranked ? 'unranked' : null);
        for (const card of cards) if (active.has(card)) card.show(standing);
      }
    } catch (error) {
      if (!controller.signal.aborted) console.warn('[Tier Maker] Card tiers unavailable', error);
    } finally {
      if (request === controller) {
        request = undefined;
        if (pending.size) void flush();
      }
    }
  }

  function refresh() {
    if (document.hidden) return;
    request?.abort();
    request = undefined;
    for (const card of active) pending.add(card);
    void flush();
  }

  return (card: Card) => {
    if (!active.size) document.addEventListener('visibilitychange', refresh);
    active.add(card);
    pending.add(card);
    if (pending.size === 1) queueMicrotask(flush);
    return () => {
      active.delete(card);
      pending.delete(card);
      if (!active.size) {
        document.removeEventListener('visibilitychange', refresh);
        request?.abort();
        request = undefined;
      }
    };
  };
}
