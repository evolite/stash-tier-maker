import { folderChoices, type Folder } from '../browser/model';
import { api, createElement, useState } from '../stash';
import { shortViewName } from './rules';

export function folderSelector(
  folders: Folder[],
  kind: string | undefined,
  folder: string,
  change: (id: string) => void,
) {
  return (
    <label className="d-block">
      Folder
      <select
        className="form-control input-control"
        aria-label="Folder"
        value={folder}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">{(kind ? kind[0].toUpperCase() + kind.slice(1) : 'Views') + ' (top level)'}</option>
        {folderChoices(folders, kind).map(([id, path]) => (
          <option key={id} value={id}>
            {path}
          </option>
        ))}
      </select>
    </label>
  );
}

type NameDialogProps = {
  title: string;
  initialName: string;
  initialFolder?: string;
  folders?: Folder[];
  kind?: string;
  close: () => void;
  submit: (name: string, folder: string) => void;
  busy: boolean;
  error?: string;
};

export function NameDialog({
  title,
  initialName,
  close,
  submit,
  busy,
  folders,
  initialFolder,
  kind,
  error,
}: NameDialogProps) {
  const [name, setName] = useState(shortViewName(initialName)),
    [folder, setFolder] = useState(initialFolder || '');
  const { Button, Form, Modal } = api.libraries.Bootstrap;
  return (
    <Modal show onHide={() => !busy && close()}>
      <Form
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          if (name.trim() && !busy) submit(name.trim(), folder);
        }}
      >
        <Modal.Header closeButton>
          <Modal.Title>{title}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {error && (
            <div role="alert" className="alert alert-danger">
              {error}
            </div>
          )}
          <Form.Group>
            <Form.Label>Name</Form.Label>
            <Form.Control
              autoFocus
              className="text-input"
              maxLength={120}
              value={name}
              onFocus={(e: React.FocusEvent<HTMLInputElement>) => e.target.select()}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
            />
          </Form.Group>
          {folders && name !== shortViewName(initialName) && (
            <Button variant="link" size="sm" onClick={() => setName(shortViewName(initialName))}>
              Use suggested name: {shortViewName(initialName)}
            </Button>
          )}
          {folders && folderSelector(folders, kind, folder, setFolder)}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {folders ? 'Save tier list' : 'Rename'}
          </Button>
        </Modal.Footer>
      </Form>
    </Modal>
  );
}
