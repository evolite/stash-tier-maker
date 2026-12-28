import { libraryIcon } from '@shared/browser/controls';
import { api, createElement } from '@shared/stash';
import type { Tier } from '../model';
import { TierBadge } from './TierBadge';
import { ToolbarMenu } from './ToolbarMenu';

type Props = {
  id: string;
  tiers: Tier[];
  current?: Tier;
  action: string;
  saving: boolean;
  change: (tier: string | null) => void;
};

export function TierMenu({ id, tiers, current, action, saving, change }: Props) {
  const Dropdown = api.libraries.Bootstrap.Dropdown;
  const title = current ? current.name + ' — ' + action : action;

  return (
    <ToolbarMenu
      id={id}
      title={title}
      saving={saving}
      toggle={current ? <TierBadge tier={current} title={title} /> : '+ Tier'}
      onSelect={(tier) => change(tier || null)}
      menuClass="tm-tier-menu"
    >
      {tiers.map((tier) => (
        <Dropdown.Item
          as="button"
          type="button"
          key={tier.id}
          eventKey={tier.id}
          className="bg-secondary text-white"
          role="menuitemradio"
          aria-checked={current?.id === tier.id}
        >
          <span className="tm-tier-swatch" style={{ backgroundColor: tier.color }} aria-hidden />
          <span className="tm-tier-name">{tier.name}</span>
          {current?.id === tier.id && libraryIcon('check', 16)}
        </Dropdown.Item>
      ))}
      {current && (
        <Dropdown.Item
          as="button"
          type="button"
          role="menuitem"
          eventKey=""
          className="bg-secondary text-white tm-tier-remove"
          title="Remove from tier and keep the Stash rating"
          aria-label="Remove from tier and keep the Stash rating"
        >
          Remove from tier
        </Dropdown.Item>
      )}
    </ToolbarMenu>
  );
}
