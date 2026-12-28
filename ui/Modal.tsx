import { api, createElement } from '@shared/stash';

export function Modal({ title, close, children, footer, locked, wide }: any) {
  const { Modal: Dialog } = api.libraries.Bootstrap;
  return (
    <Dialog
      show
      onHide={close}
      size={wide ? 'lg' : undefined}
      backdrop={locked ? 'static' : true}
      keyboard={!locked}
      scrollable
    >
      <Dialog.Header closeButton={!locked}>
        <Dialog.Title>{title}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Body>{children}</Dialog.Body>
      {footer && <Dialog.Footer>{footer}</Dialog.Footer>}
    </Dialog>
  );
}
