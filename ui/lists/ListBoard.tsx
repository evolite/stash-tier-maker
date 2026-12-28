import './lists.css';
import { LibraryArt } from '@shared/browser/LibraryArt';
import { createElement, Fragment, useEffect, useMemo, useRef, useState } from '@shared/stash';
import { rpc } from '../api';
import { Editor } from '../board/Editor';
import { contrast, dragProps, insertion } from '../board/layout';
import { moveRows } from '../board/moves';
import { orderedRequest } from '../board/useBoardSession';
import { ActionButton, icon } from '../controls';
import { errorText, label, type Kind, type Move } from '../model';
import { Ratings } from '../ratings/Ratings';
import { tierEntries } from '../views/entries';
import { REST } from '../views/matching';

type ListBoardProps = {
  kind: Kind;
  title: string;
  library: any;
  lead: React.ReactNode;
  open: (view: string) => void;
  reload: () => void;
};

export function ListBoard({ kind, title, library, lead, open, reload }: ListBoardProps) {
  const [board, setBoard] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [dialog, setDialog] = useState(''),
    [dragging, setDragging] = useState(null),
    [over, setOver] = useState(null);
  const drag = useRef<string>(null);
  const lists = useMemo(
    () =>
      tierEntries(library, kind, '')
        .filter((x) => x.group === kind && !x.directory)
        .concat({ id: REST, name: 'Unsorted', group: kind, subjects: [] }),
    [library, kind],
  );
  const byId = new Map(lists.map((x) => [x.id, x]));

  async function send(args: object) {
    setBusy(true);
    setError('');
    try {
      setBoard(await orderedRequest(() => rpc({ ...args, kind })));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void send({ op: 'listBoard' });
  }, []);

  function move(m: Move) {
    setBoard({ ...board, rows: moveRows(board.rows, m) });
    void send({
      op: 'rankList',
      view: m.item,
      tier: m.tier,
      anchor: m.anchor,
      after: m.after,
      rev: board.rev,
    });
  }

  // The half of a tile under the pointer says which side of it the list lands on.
  function slotAt(e: any, ids: string[]) {
    const tile = e.target.closest('[data-list]');
    if (!tile) return ids.length;
    const { left, width } = tile.getBoundingClientRect();
    return ids.indexOf(tile.dataset.list) + Number(e.clientX > left + width / 2);
  }
  function target(tier: string | null, ids: string[]) {
    return {
      onDragOver(e: any) {
        if (!drag.current || busy) return;
        e.preventDefault();
        setOver(tier || '');
      },
      onDrop(e: any) {
        const id = drag.current;
        if (!id) return;
        e.preventDefault();
        drag.current = null;
        setDragging(null);
        setOver(null);
        if (busy) return;
        const held = ids.indexOf(id);
        if (!tier) {
          if (held < 0 && board.tiers.some((t: any) => board.rows[t.id].includes(id)))
            move({ item: id, tier: null });
          return;
        }
        const slot = slotAt(e, ids);
        if (held < 0 || (slot !== held && slot !== held + 1)) move(insertion(ids, slot, id, tier));
      },
    };
  }

  function tile(id: string) {
    const list = byId.get(id);
    if (!list) return null;
    // Until a list is placed, size decides, so there is no strength to show.
    const placed = Object.keys(board.strengths).length > 0;
    const strength = placed ? Math.round(board.strengths[id] ?? board.unplaced) + '%' : '';
    return (
      <button
        key={id}
        type="button"
        data-list={id}
        className={'tm-list' + (dragging === id ? ' tm-lifted' : '')}
        title={list.name + (strength && ', strength ' + strength)}
        onClick={() => open(id)}
        {...dragProps(drag, id, setDragging, busy)}
        onDragEnd={() => {
          drag.current = null;
          setDragging(null);
          setOver(null);
        }}
      >
        <LibraryArt subjects={list.subjects} small={false} glyph={label(kind).toLowerCase()} />
        <span className="tm-list-name">{list.name}</span>
        {strength && <small>{strength}</small>}
      </button>
    );
  }

  const placedIds = new Set(board ? board.tiers.flatMap((t: any) => board.rows[t.id]) : []);
  const loose = lists.map((x) => x.id).filter((id) => !placedIds.has(id));

  return (
    <Fragment>
      <header className="tm-head">
        {lead}
        <div className="tm-title">
          <small>{kind}</small>
          <h1 title={title}>{title}</h1>
        </div>
        <ActionButton title="Refresh board" glyph="Sync" disabled={busy} compact onClick={reload} />
        <ActionButton
          title="Edit tiers"
          glyph="SlidersH"
          disabled={!board || busy}
          compact="adaptive"
          onClick={() => setDialog('tiers')}
        />
        <ActionButton
          title="Review ratings…"
          glyph="Eye"
          className="tm-review"
          disabled={!board || busy}
          compact="adaptive"
          aria-haspopup="dialog"
          onClick={() => setDialog('ratings')}
        />
      </header>
      {error && (
        <div className="tm-error" role="alert">
          {error}
          <ActionButton title="Reload" glyph="Sync" disabled={busy} onClick={reload} />
        </div>
      )}
      {board ? (
        <div className="tm-board tm-lists">
          <p className="tm-lists-help">
            {'A higher list counts for more and can move ratings further from the middle. ' +
              (placedIds.size
                ? 'Lists you have not placed count at ' + board.unplaced + '%.'
                : 'Until you place one, bigger lists count more.')}
          </p>
          {board.tiers.map((tier: any) => (
            <section
              key={tier.id}
              className={'tm-tier' + (over === tier.id ? ' tm-over' : '')}
              aria-label={tier.name}
              {...target(tier.id, board.rows[tier.id])}
            >
              <div className="tm-label" style={{ backgroundColor: tier.color, color: contrast(tier.color) }}>
                <div>
                  <strong>{tier.name}</strong>
                </div>
              </div>
              <div className="tm-list-cells">{board.rows[tier.id].map(tile)}</div>
            </section>
          ))}
          <section
            className={'tm-loose' + (over === '' ? ' tm-over' : '')}
            aria-label="Not placed"
            {...target(null, loose)}
          >
            <h2>Not placed</h2>
            <div className="tm-list-cells">{loose.map(tile)}</div>
          </section>
        </div>
      ) : (
        !error && (
          <div className="tm-loading" role="status">
            {icon('LayerGroup')}
            Loading lists…
          </div>
        )
      )}
      {dialog === 'tiers' && board && (
        <Editor
          percent
          board={board}
          close={() => setDialog('')}
          save={(args: object) => {
            setDialog('');
            void send({ ...args, op: 'configureLists', rev: board.rev });
          }}
        />
      )}
      {dialog === 'ratings' && board && (
        <Ratings kind={kind} board={board.overall} eligible={new Set()} close={() => setDialog('')} />
      )}
    </Fragment>
  );
}
