import { createElement } from '../stash';
import { LibraryButton, libraryIcon } from './controls';
import { Breadcrumbs } from './Breadcrumbs';
import { LibraryArt } from './LibraryArt';
import type { LibraryEntry, LibraryGroup, LibraryPath, visibleEntries } from './model';
import type { LibraryBrowser } from './useLibraryBrowser';

type Rows = ReturnType<typeof visibleEntries>;
type SectionProps = {
  browser: LibraryBrowser;
  list: { g: LibraryGroup; folder: string; rows: Rows; order: LibraryEntry[] };
  side: boolean;
  tree: boolean;
  search: string;
  selected: Set<string>;
  peek: LibraryPath;
  setPeek: React.Dispatch<React.SetStateAction<LibraryPath>>;
  setQuery: (value: string) => void;
};

function entryArt(x: LibraryEntry, tree: boolean, open: boolean, glyph: string) {
  if (!x.directory) return <LibraryArt subjects={x.subjects} small={tree} glyph={glyph} />;
  const symbol = libraryIcon(tree && open ? 'open' : 'folder');
  if (tree) return symbol;
  return (
    <span className="lb-art lb-symbol" data-count="0" aria-hidden>
      {symbol}
    </span>
  );
}

export function LibrarySection({
  browser: b,
  list: { g, folder, rows, order },
  side,
  tree,
  search,
  selected,
  peek,
  setPeek,
  setQuery,
}: SectionProps) {
  const { index, config: c } = b;
  const addFolder = (g: LibraryGroup, parent: string) => (
    <LibraryButton
      title={'New folder in ' + (index.byId.get(parent)?.name || g.label)}
      glyph="newFolder"
      disabled={b.locked}
      onClick={() => b.promptFor('create', g.id, undefined, parent)}
    />
  );
  const currentFolder = side && tree && !c.home ? null : b.here(g.id);
  const fixed = g.fixed?.map((entry) => (
    <button
      key={entry.id}
      type="button"
      className="lb-all"
      aria-current={entry.active ? 'page' : undefined}
      onClick={() => b.open(entry)}
      {...b.drop(g.id)}
    >
      {side && libraryIcon(g.glyph)}
      {entry.name}
      {!side && libraryIcon('right', 13)}
    </button>
  ));
  const row = ({ x, depth }: Rows[number]) => {
    const dir = !!x.directory,
      open = dir && !b.folded.has(x.id);
    const n = dir ? index.children.get(x.id)?.length || 0 : 0;
    const active = dir ? currentFolder === x.id : x.active;
    const currentPath = search ? [g.label, ...index.trail(x.parent).map((p: any) => p.name)].join(' / ') : '';
    const subtitle = currentPath || (dir ? (tree ? String(n) : n + (n === 1 ? ' item' : ' items')) : '');
    const edit = () => b.promptFor('actions', g.id, x);
    const over = dir
      ? b.drop(g.id, x.id, () => {
          if (search) return;
          if (tree) b.fold([x.id], false);
          else setPeek((prev: LibraryPath) => ({ ...prev, [g.id]: x.id }));
        })
      : {};
    const selectedHere = selected.has(x.id);
    return (
      <div
        key={x.id}
        className={
          'lb-entry' +
          (dir ? ' lb-directory' : '') +
          (selectedHere ? ' lb-selected' : '') +
          (active ? ' lb-current' : '')
        }
        style={tree ? { paddingInlineStart: Math.min(depth * 16, side ? 72 : 200) + 'px' } : undefined}
        onContextMenu={(e: any) => {
          e.preventDefault();
          edit();
        }}
        {...over}
      >
        {tree && dir && !search && (
          <LibraryButton
            title={(open ? 'Collapse ' : 'Expand ') + x.name}
            glyph={open ? 'down' : 'right'}
            className="lb-btn lb-twist"
            aria-expanded={open}
            onClick={() => b.fold([x.id], open)}
          />
        )}
        <button
          type="button"
          className="lb-open"
          title={[x.name, subtitle].filter(Boolean).join(', ')}
          aria-current={active ? 'page' : undefined}
          aria-pressed={selectedHere}
          draggable={!b.locked}
          onClick={(e) => b.choose(e, x, order)}
          onDragStart={(e: any) => b.startDrag(e, x)}
          onDragEnd={b.finishDrag}
        >
          {entryArt(x, tree, open, g.glyph)}
          <span className="lb-caption">
            <span className="lb-name">{x.name}</span>
            {subtitle && <small className={currentPath ? 'lb-path' : ''}>{subtitle}</small>}
          </span>
        </button>
        <LibraryButton
          title={'Actions for ' + x.name}
          glyph="more"
          className="lb-btn lb-more"
          disabled={b.locked}
          onClick={edit}
        />
      </div>
    );
  };

  // After spring-loading a cover folder, the space between its children
  // remains a drop target even if the original folder tile is gone.
  const preview = peek[g.id] && b.drop(g.id, folder);
  const background = (action: 'onDragOver' | 'onDrop') => (e: any) => {
    if (!e.target.closest('.lb-directory,.lb-heading,.lb-crumbs,.lb-all')) preview[action](e);
  };
  return (
    <section
      className="lb-group"
      aria-label={g.label}
      {...(preview
        ? {
            onDragOver: background('onDragOver'),
            onDragLeave: preview.onDragLeave,
            onDrop: background('onDrop'),
          }
        : {})}
    >
      <div className="lb-heading" {...b.drop(g.id)}>
        {!side && libraryIcon(g.glyph)}
        <button
          type="button"
          onClick={() => {
            setQuery('');
            b.visit(g.id, '');
          }}
        >
          {g.label}
        </button>
        <span className="lb-rule" />
        {!side && fixed}
        {g.createView && (
          <LibraryButton
            title={'New ' + g.glyph + ' tier list'}
            glyph="plus"
            disabled={b.locked}
            onClick={() => b.createView(g.id)}
          />
        )}
        {addFolder(g, folder)}
      </div>
      {side && fixed}
      {folder && (!tree || !side) && !search ? <Breadcrumbs browser={b} group={g} id={folder} /> : null}
      {rows.length ? (
        <div className={tree ? 'lb-tree' : 'lb-grid lb-covers'}>{rows.map(row)}</div>
      ) : (
        <div className="lb-empty" {...(!search ? b.drop(g.id, folder) : {})}>
          {search ? 'No matches' : folder ? 'Empty folder' : 'No tier lists yet'}
        </div>
      )}
    </section>
  );
}
