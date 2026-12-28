import { api, createElement, useEffect, useState } from '@shared/stash';
import { icon } from '../controls';
import { contrast } from '../board/layout';
import { score, type CardStanding, type Kind } from '../model';
import { rankPath } from '../views/navigation';
import { cardTiers } from './cardTiers';
import type { ListRank } from './ranks';
import { useRankings } from './useRankings';

const subscribe = {
  scenes: cardTiers('scenes'),
  performers: cardTiers('performers'),
  studios: cardTiers('studios'),
};

type Props = { kind: Kind; id: string; rating100?: number | null };

// A card is itself a link: nothing here may follow it.
const swallowBubble = (e: React.SyntheticEvent) => e.stopPropagation();
function swallow(e: React.SyntheticEvent) {
  e.preventDefault();
  e.stopPropagation();
}

export function CardBadge({ kind, id, rating100 }: Props) {
  const [standing, show] = useState<CardStanding>(null);
  useEffect(() => subscribe[kind]({ id, show }), [kind, id]);
  if (!standing) return null;

  const { Button, OverlayTrigger, Popover } = api.libraries.Bootstrap;
  const ranked = standing === 'unranked' ? null : standing;
  const behind = ranked && rating100 != null ? ranked.score - rating100 : 0;
  const lists = ranked?.lists ?? 0;
  const summary = ranked
    ? 'Overall ' +
      ranked.band +
      ', ' +
      score(ranked.score) +
      ', on ' +
      lists +
      (lists === 1 ? ' list' : ' lists')
    : 'Not on any tier list';

  return (
    <OverlayTrigger
      trigger="click"
      rootClose
      placement="auto"
      overlay={
        // Portal events still bubble to the card in React's tree.
        <Popover id={'tm-card-' + kind + '-' + id} className="tm-card-breakdown" onClick={swallowBubble}>
          <Popover.Title>
            {ranked
              ? 'Overall ' + score(ranked.score) + ' · #' + ranked.rank + ' of ' + ranked.total
              : 'Not on any tier list yet'}
          </Popover.Title>
          {ranked && <Breakdown kind={kind} id={id} />}
        </Popover>
      }
    >
      <Button
        variant="secondary"
        size="sm"
        className={'tm-card-badge' + (ranked ? '' : ' tm-unranked')}
        title={summary + (behind ? '. Stash rating is ' + score(rating100) : '')}
        aria-label={summary}
        onClick={swallow}
      >
        <span
          className="tm-card-band"
          style={ranked && { backgroundColor: ranked.color, color: contrast(ranked.color) }}
        >
          {ranked ? ranked.band : '?'}
        </span>
        <span className="tm-card-score">
          <span>
            {ranked ? score(ranked.score) : '—'}
            {!!behind && (
              <small>
                {' '}
                {icon(behind > 0 ? 'CaretUp' : 'CaretDown')}
                {score(Math.abs(behind))}
              </small>
            )}
          </span>
          <span className="tm-card-pips" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <i key={i} className={i < lists ? 'tm-on' : ''} />
            ))}
          </span>
        </span>
      </Button>
    </OverlayTrigger>
  );
}

// Mounted with the popover, so the lists are read only when it opens.
function Breakdown({ kind, id }: { kind: Kind; id: string }) {
  const { Badge, ListGroup, ProgressBar } = api.libraries.Bootstrap;
  const { placement, failure } = useRankings(kind, id);
  // Scene pages load in full, as from the detail page links.
  const Link = kind === 'scenes' ? 'a' : api.libraries.ReactRouterDOM.Link;

  function row({ id: list, name, tier, rank, population }: ListRank) {
    const { name: letter, color } = placement.tiers.find((t) => t.id === tier);
    const path = rankPath(kind, list, id);
    return (
      <ListGroup.Item
        key={list}
        action
        as={Link}
        className="tm-card-list"
        {...(kind === 'scenes' ? { href: path } : { to: path })}
      >
        <Badge style={{ backgroundColor: color, color: contrast(color) }}>{letter}</Badge>
        <span>
          {name || 'All ' + kind}
          <ProgressBar now={(100 * (population - rank + 1)) / population} />
        </span>
        <small>{'#' + rank.toLocaleString() + ' of ' + population.toLocaleString()}</small>
      </ListGroup.Item>
    );
  }

  return (
    <ListGroup variant="flush">
      {placement?.lists.map(row)}
      {failure && <ListGroup.Item role="alert">{failure}</ListGroup.Item>}
    </ListGroup>
  );
}
