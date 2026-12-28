import { api, createElement, useState } from '@shared/stash';

type Props = {
  id: string;
  title: string;
  toggle: React.ReactNode;
  saving?: boolean;
  onSelect: (key: string) => void;
  menuClass?: string;
  children?: React.ReactNode;
};

// A dropdown that looks like the ones in Stash's own detail toolbars.
export function ToolbarMenu({ id, title, toggle, saving, onSelect, menuClass = '', children }: Props) {
  const Dropdown = api.libraries.Bootstrap.Dropdown;
  const [open, setOpen] = useState(false);

  return (
    <Dropdown
      className="d-flex align-items-center"
      show={open}
      onToggle={(show: boolean) => setOpen(show && !saving)}
      onSelect={onSelect}
    >
      <Dropdown.Toggle
        type="button"
        variant="secondary"
        size="sm"
        className="minimal tm-toolbar-toggle"
        id={id}
        aria-haspopup="menu"
        aria-label={title}
        aria-busy={saving}
        aria-disabled={saving}
        title={title}
      >
        {toggle}
      </Dropdown.Toggle>
      {/* Both the performer header and the scrolling scene tabs can clip a menu. */}
      {open &&
        api.ReactDOM.createPortal(
          <Dropdown.Menu
            className={'bg-secondary text-white tm-toolbar-menu ' + menuClass}
            role="menu"
            aria-labelledby={id}
            flip
            popperConfig={{
              modifiers: [
                { name: 'flip', options: { padding: 8 } },
                { name: 'preventOverflow', options: { padding: 8 } },
              ],
            }}
          >
            {children}
          </Dropdown.Menu>,
          document.body,
        )}
    </Dropdown>
  );
}
