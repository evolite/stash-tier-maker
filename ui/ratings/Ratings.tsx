import { rpc } from '../api';
import { ActionButton } from '../controls';
import { Modal } from '../Modal';
import { errorText, label, score, type Tier } from '../model';
import { preview, proposals, writeRatings } from './changes';
import { useUnloadWarning } from '@shared/hooks';
import { api, createElement, Fragment, useEffect, useMemo, useRef, useState } from '@shared/stash';

export function Ratings({ kind, board, eligible, review, filtered, listName, close }: any) {
  // All items covers everything ranked; a list or tier covers just its own.
  const scope = filtered || review ? 'view' : 'all';
  const target = review
    ? (review.length === 1 ? 'Tier ' : 'Tiers ') + review.map((t: Tier) => t.name).join(', ')
    : filtered && listName;
  const [overwrite, setOverwrite] = useState(true);
  const [data, setData] = useState(null),
    [page, setPage] = useState(0);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [summary, setSummary] = useState(null);
  const toast = api.hooks?.useToast?.();
  const cancel = useRef(false);
  const [stopping, setStopping] = useState(false);
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setPage(0);
    setError('');
    rpc({ op: 'scores', kind }, c.signal)
      .then(async ({ rev, scores, pending }) => {
        if (rev !== board.rev) throw new Error('The board changed. Reload it before applying ratings.');
        const found = await preview(kind, proposals(board, eligible, scores, scope, review), c.signal);
        return { ...found, pending };
      })
      .then((result) => {
        if (!c.signal.aborted) setData(result);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e));
      });
    return () => c.abort();
  }, []);
  useUnloadWarning(busy);
  // Highest proposed rating first.
  const all = useMemo(() => [...(data?.changes || [])].sort((a: any, b: any) => b.value - a.value), [data]);
  const unrated = useMemo(() => all.filter((r: any) => r.old === null), [all]);
  const changes = overwrite ? all : unrated;
  const overwrites = overwrite ? all.length - unrated.length : 0;
  const apply = async () => {
    cancel.current = false;
    setBusy(true);
    setSummary({ saved: 0, failed: 0, conflicts: 0, stopped: 0, unchanged: 0 });
    try {
      const done = await writeRatings(kind, board, changes, setSummary, cancel);
      setSummary(done);
      if (done.saved) toast?.success(done.saved + (done.saved === 1 ? ' rating saved' : ' ratings saved'));
    } catch (e) {
      setError(errorText(e) + ' Reopen the preview to verify remaining changes.');
    } finally {
      setBusy(false);
    }
  };
  const { Button, ButtonGroup, ProgressBar, Table } = api.libraries.Bootstrap;
  const paged = changes.length > 40;
  const footer = !summary ? (
    <Fragment>
      {overwrites > 0 && <small className="text-danger w-100">Replaced ratings can’t be restored.</small>}
      {paged && (
        <ActionButton
          title="Previous"
          glyph="ChevronLeft"
          disabled={!page}
          onClick={() => setPage(page - 1)}
        />
      )}
      {paged && (
        <ActionButton
          title="Next"
          glyph="ChevronRight"
          disabled={(page + 1) * 40 >= changes.length}
          onClick={() => setPage(page + 1)}
        />
      )}
      <span className="mr-auto" />
      <ActionButton title="Cancel" onClick={close} />
      <ActionButton
        title={'Apply ' + changes.length + (changes.length === 1 ? ' rating' : ' ratings')}
        glyph="Check"
        className="tm-write"
        disabled={!changes.length}
        onClick={apply}
      />
    </Fragment>
  ) : busy ? (
    <ActionButton
      title={stopping ? 'Stopping…' : 'Stop after this batch'}
      disabled={stopping}
      onClick={() => {
        cancel.current = true;
        setStopping(true);
      }}
    />
  ) : (
    <ActionButton title="Done" glyph="Check" className="tm-primary" onClick={close} />
  );
  return (
    <Modal
      title={target ? 'Review ratings: ' + target : 'Review ratings'}
      close={close}
      locked={busy}
      wide
      footer={footer}
    >
      {error && <p role="alert">{error}</p>}
      {summary ? (
        <>
          <h4>{busy ? 'Saving to Stash…' : 'Rating results'}</h4>
          {busy && (
            <ProgressBar
              animated
              label="Ratings processed"
              srOnly
              max={changes.length}
              now={summary.saved + summary.unchanged + summary.conflicts + summary.failed}
            />
          )}
          <p>
            {summary.saved +
              ' saved, ' +
              summary.unchanged +
              ' already current, ' +
              summary.conflicts +
              (summary.conflicts === 1 ? ' conflict, ' : ' conflicts, ') +
              summary.failed +
              ' unconfirmed, ' +
              summary.stopped +
              ' stopped'}
          </p>
          {summary.problems?.length > 0 && <p>{summary.problems.slice(0, 30).join(', ')}</p>}
        </>
      ) : (
        <>
          {data && (
            <ButtonGroup size="sm" className="mb-3" aria-label="Which ratings to write">
              {(
                [
                  [true, 'All changes', all.length],
                  [false, 'Unrated only', unrated.length],
                ] as const
              ).map(([value, text, count]) => (
                <Button
                  key={text}
                  variant={overwrite === value ? 'primary' : 'secondary'}
                  aria-pressed={overwrite === value}
                  onClick={() => {
                    setOverwrite(value);
                    setPage(0);
                  }}
                >
                  {text + ' (' + count + ')'}
                </Button>
              ))}
            </ButtonGroup>
          )}
          {!data && !error && <p>Checking current ratings…</p>}
          {data && (
            <p>
              {changes.length +
                (changes.length === 1 ? ' rating will change: ' : ' ratings will change: ') +
                overwrites +
                ' replaced, ' +
                (changes.length - overwrites) +
                ' new.' +
                (data.missing ? ' ' + data.missing + ' unavailable.' : '')}
            </p>
          )}
          {data?.pending.length > 0 && (
            <p role="status">{'Not counted until you open them once: ' + data.pending.join(', ') + '.'}</p>
          )}
          {changes.length > 0 && (
            <Table size="sm" striped variant="dark">
              <thead>
                <tr>
                  {[label(kind), 'Tier', 'Current', 'Proposed', 'Change'].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {changes.slice(page * 40, page * 40 + 40).map((r: any) => (
                  <tr key={r.id}>
                    <td>{r.title}</td>
                    <td>{r.tier}</td>
                    <td>{r.old === null ? '—' : score(r.old)}</td>
                    <td>{score(r.value)}</td>
                    <td className={'text-nowrap ' + (r.value > r.old ? 'text-success' : 'text-danger')}>
                      {r.old !== null && (r.value > r.old ? '▲ ' : '▼ ') + score(Math.abs(r.value - r.old))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      )}
    </Modal>
  );
}
