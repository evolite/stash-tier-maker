import { useUnloadWarning } from '@shared/hooks';
import { api, createElement, Fragment, useLayoutEffect, useRef, useState } from '@shared/stash';
import { orderedRequest } from '../board/useBoardSession';
import { errorText, label } from '../model';
import { placeFromDetail, type DetailItem } from './place';
import type { Placement } from './ranks';
import { TierMenu } from './TierMenu';
import { ToolbarMenu } from './ToolbarMenu';

type PickerProps = DetailItem & { placement: Placement; refresh: () => void };

export function TierPicker({ kind, item, rating100, placement, refresh }: PickerProps) {
  const client = api.libraries.Apollo?.useApolloClient?.();
  const marker = useRef<HTMLSpanElement>(null);
  const [rating, setRating] = useState<Element>();
  const [saving, setSaving] = useState(false);
  const toast = api.hooks?.useToast?.();
  const [picked, pick] = useState('');
  useUnloadWarning(saving);
  // Start on a list the item is already on.
  const { choices } = placement;
  const view = choices.some((x) => x.id === picked)
    ? picked
    : (choices.find((x) => placement.lists.some((held) => held.id === x.id)) ?? choices[0])?.id;
  const held = placement.lists.find((x) => x.id === view)?.tier;
  const current = placement.tiers.find((t) => t.id === held);
  const action =
    (current ? 'Move ' : 'Place ') +
    label(kind).toLowerCase() +
    ' at the end of a tier and update its combined Stash rating. Undo keeps the rating.';

  // RatingSystem has no item ID. Locate only this detail panel's controls.
  useLayoutEffect(() => {
    const node = marker.current;
    setRating(
      kind === 'scenes'
        ? node.closest('.scene-tabs')?.querySelector('.scene-toolbar-group')
        : node
            .closest(kind === 'studios' ? '.studio-head' : '.performer-head')
            ?.querySelector('.quality-group'),
    );
  }, [kind]);

  async function change(tier: string | null) {
    if (saving || tier === (held ?? null)) return;
    setSaving(true);
    try {
      const { value, warning } = await orderedRequest(() =>
        placeFromDetail({ kind, item, rating100 }, placement, view, tier),
      );
      if (warning) toast?.error(warning);
      if (value !== undefined && client) {
        // The verified write uses fetch. Notify Stash's native stars without
        // reloading the player or replacing a more recent manual edit.
        const { cache } = client;
        const id = cache.identify({ __typename: label(kind), id: item });
        if (id)
          cache.modify({
            id,
            fields: { rating100: (old: number | null) => (old === rating100 ? value : old) },
          });
      }
      refresh();
    } catch (e) {
      toast?.error(errorText(e));
      refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <span ref={marker} hidden />
      {rating &&
        view &&
        api.ReactDOM.createPortal(
          <Fragment>
            <ToolbarMenu
              id={'tm-list-' + kind + '-' + item}
              title="Tier list"
              saving={saving}
              toggle={<span className="tm-list-choice">{choices.find((x) => x.id === view).name}</span>}
              onSelect={pick}
            >
              {choices.map((x) => (
                <api.libraries.Bootstrap.Dropdown.Item
                  as="button"
                  type="button"
                  key={x.id}
                  eventKey={x.id}
                  className="bg-secondary text-white"
                  role="menuitemradio"
                  aria-checked={x.id === view}
                >
                  {x.name}
                </api.libraries.Bootstrap.Dropdown.Item>
              ))}
            </ToolbarMenu>
            <TierMenu
              id={'tm-tier-' + kind + '-' + item}
              tiers={placement.tiers}
              current={current}
              action={action}
              saving={saving}
              change={change}
            />
          </Fragment>,
          rating,
        )}
    </>
  );
}
