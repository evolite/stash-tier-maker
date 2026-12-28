import { useThemeRef } from '@shared/theme';
import { api, React, createElement, Fragment } from '@shared/stash';
import { rankPath } from '../views/navigation';
import type { DetailItem } from './place';
import { useRankings } from './useRankings';
import { TierPicker } from './TierPicker';

function DetailRank({ kind, item, rating100 }: DetailItem) {
  const theme = useThemeRef();
  const { placement, failure, refresh } = useRankings(kind, item);
  if (!placement && !failure) return null;
  // Let the browser unload the scene player. Stash 0.32 can leave player
  // callbacks running against a disposed element on in-app transitions.
  const Link = kind === 'scenes' ? 'a' : api.libraries.ReactRouterDOM.Link;
  return (
    <>
      {placement && (
        <TierPicker kind={kind} item={item} rating100={rating100} placement={placement} refresh={refresh} />
      )}
      {(failure || placement?.lists.length > 0) && (
        <nav ref={theme} className={'tm-detail-rank tm-detail-rank-' + kind} aria-label="Tier Maker rankings">
          {placement?.lists.map(({ id, name, rank, population, folder }) => {
            const path = rankPath(kind, id, item);
            return (
              <Link key={id} {...(kind === 'scenes' ? { href: path } : { to: path })}>
                <span>{'#' + rank.toLocaleString() + ' of ' + population.toLocaleString()}</span>
                <span>
                  {name || 'All ' + kind}
                  {folder && <small>{folder}</small>}
                </span>
              </Link>
            );
          })}
          {failure && (
            <small role="alert">
              {failure}{' '}
              <button type="button" className="btn btn-link" onClick={refresh}>
                Retry
              </button>
            </small>
          )}
        </nav>
      )}
    </>
  );
}

// Another plugin adding tabs may have wrapped Stash's panes in fragments.
function intoDetailsPane(node: any, rank: React.ReactElement): any {
  if (Array.isArray(node)) return node.map((child) => intoDetailsPane(child, rank));
  const { eventKey, children } = node?.props ?? {};
  if (eventKey === 'scene-details-panel') return React.cloneElement(node, {}, rank, children);
  if (node?.type !== api.React.Fragment) return node;
  const inner = intoDetailsPane(children, rank);
  return React.cloneElement(node, {}, ...(Array.isArray(inner) ? inner : [inner]));
}

export function registerRanks() {
  // Keep the host's panes and children intact. A different Stash layout can
  // omit the detail slot without affecting the rest of the page.
  api.patch.before('ScenePage.TabContent', (...args: any[]) => {
    const props = args[0],
      item = props?.scene?.id;
    if (!item) return args;
    const rank = (
      <DetailRank
        key={'tm-scene-' + item}
        kind="scenes"
        item={String(item)}
        rating100={props.scene.rating100}
      />
    );
    args[0] = { ...props, children: intoDetailsPane(props.children, rank) };
    return args;
  });
  api.patch.before('PerformerDetailsPanel.DetailGroup', (...args: any[]) => {
    const props = args[0],
      item = props?.performer?.id;
    if (item)
      args[0] = {
        ...props,
        children: [
          <DetailRank
            key={'tm-performer-' + item}
            kind="performers"
            item={String(item)}
            rating100={props.performer.rating100}
          />,
          props.children,
        ],
      };
    return args;
  });
  api.patch.after?.('StudioDetailsPanel', (...args: any[]) => {
    const studio = args[0]?.studio;
    const panel = args.at(-1);
    if (!studio?.id || !panel) return panel;
    return (
      <>
        <DetailRank
          key={'tm-studio-' + studio.id}
          kind="studios"
          item={String(studio.id)}
          rating100={studio.rating100}
        />
        {panel}
      </>
    );
  });
}
