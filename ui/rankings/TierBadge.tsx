import { api, createElement, Fragment, PATH, React } from '@shared/stash';
import { contrast } from '../board/layout';
import type { Kind, TierLabel } from '../model';
import { CardBadge } from './CardBadge';

export function TierBadge({ tier, title }: { tier: TierLabel; title?: string }) {
  return (
    <span
      className="tm-tier-badge"
      title={title ?? 'Tier: ' + tier.name}
      style={{ backgroundColor: tier.color, color: contrast(tier.color) }}
    >
      {tier.name}
    </span>
  );
}

export function registerCardTiers() {
  function overlay(kind: Kind, record: any, original: React.ReactNode) {
    const id: string = record?.id;
    // Tier Maker's candidates are unplaced. Avoid a lookup on each draw.
    if (!/^[1-9]\d{0,18}$/.test(id) || window.location.pathname.startsWith(PATH)) return original;
    return (
      <>
        {original}
        <CardBadge key={id} kind={kind} id={String(id)} rating100={record.rating100} />
      </>
    );
  }
  api.patch.after?.('SceneCard.Image', (...args: any[]) => overlay('scenes', args[0]?.scene, args.at(-1)));
  api.patch.after?.('PerformerCard.Overlays', (...args: any[]) =>
    overlay('performers', args[0]?.performer, args.at(-1)),
  );
  // StudioCard returns a GridCard without a separately patchable overlay.
  api.patch.after?.('StudioCard', (...args: any[]) => {
    const card = args.at(-1);
    if (!React.isValidElement<{ overlays?: React.ReactNode }>(card)) return card;
    const overlays = overlay('studios', args[0]?.studio, card.props.overlays);
    return overlays === card.props.overlays ? card : React.cloneElement(card, { overlays });
  });
}
