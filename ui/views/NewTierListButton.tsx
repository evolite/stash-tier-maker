import { libraryIcon } from '@shared/browser';
import { api, createElement, Fragment, useState } from '@shared/stash';
import { ActionButton } from '../controls';
import { Modal } from '../Modal';
import { kinds, label, type Kind } from '../model';

export function NewTierListButton({ disabled, create }: { disabled: boolean; create: (kind: Kind) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton
        title="New tier list"
        glyph="Plus"
        className="tm-new"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
      />
      {open && (
        <Modal title="New tier list" close={() => setOpen(false)}>
          <div className="tm-list-kinds">
            {kinds.map((kind) => (
              <api.libraries.Bootstrap.Button
                key={kind}
                variant="secondary"
                disabled={disabled}
                onClick={() => {
                  setOpen(false);
                  create(kind);
                }}
              >
                {libraryIcon(label(kind).toLowerCase(), 24)}
                {label(kind) + 's'}
              </api.libraries.Bootstrap.Button>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
