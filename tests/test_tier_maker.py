import importlib.util
import sqlite3
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('tiers', Path(__file__).resolve().parents[1]/'backend/main.py')
tiers = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tiers)
# "All" is calculated, so these tests rank on a list of each kind.
MAIN = {'scenes': '1' * 32, 'performers': '2' * 32, 'studios': '3' * 32}


def add_main_lists(store):
    with store.db:
        for kind, ident in MAIN.items():
            store.db.execute("INSERT INTO views VALUES(?,?,'Main','{}',NULL)", (ident, kind))


class BoardTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)/'tier-maker.sqlite3'
        self.store = tiers.Store(self.path)
        self.addCleanup(lambda: self.store.db.close())
        add_main_lists(self.store)
        self.kind, self.view = 'scenes', MAIN['scenes']
        self.board = {}

    def call(self, op, **args):
        data = dict(kind=self.kind, op=op, view=self.view, rev=self.board.get('rev'),
                    generation=self.board.get('generation'))
        data.update(args)
        if data['view'] in MAIN.values():
            data['view'] = MAIN[data['kind']]
        if data['view'] == 'draft':
            data.setdefault('list', MAIN[data['kind']])
        result = self.store.request(data)
        if 'generation' in result:
            self.board = result
        return result

    def open(self, ids, view=None, kind='scenes', signature='{}'):
        self.kind, self.view = kind, view or MAIN[kind]
        return self.call('open', ids=list(ids), signature=signature)

    def test_upgrading_adds_an_independent_studio_board_with_shared_saved_placements(self):
        for kind, tier in [('scenes', 'S'), ('performers', 'A')]:
            self.call('setTier', kind=kind, item=1, tier=tier, rev=0)
        with self.store.db:
            self.store.db.execute("DELETE FROM boards WHERE kind='studios'")
        self.store.db.close()
        self.store = tiers.Store(self.path)
        board = self.open([1, 2], kind='studios')
        self.assertEqual((board['rev'], board['rows']['S']), (0, []))
        folder = self.call('saveFolder', name='Networks')['id']
        saved = self.call('saveView', name='Studios', folder=folder, filters={'q': 'North'})['id']
        self.open([1], saved, 'studios', '{"q":"North"}')
        self.call('move', item=1, tier='B')
        self.assertEqual(self.open([1, 2], kind='studios')['rows']['B'], [])
        self.assertEqual(self.call('rankContext', item=1)['lists'][1]['id'], saved)
        self.open([1], saved, 'studios', '{"q":"North"}')
        self.call('undo')
        self.assertEqual(self.store.ordered('studios', MAIN['studios'], 'B'), [])
        self.assertEqual(self.store.ordered('scenes', MAIN['scenes'], 'S'), ['1'])
        self.assertEqual(self.store.ordered('performers', MAIN['performers'], 'A'), ['1'])

    def test_each_list_ranks_an_item_on_its_own(self):
        saved = self.call('saveView', name='Films', filters={})['id']
        self.open([1, 2, 3])
        for key, tier in [('1', 'S'), ('2', 'A'), ('3', 'B')]:
            self.call('move', item=key, tier=tier)
        self.open([1, 2, 3], saved)
        self.assertEqual(self.board['hand'].__len__(), 3)
        for key, tier in [('3', 'S'), ('1', 'F')]:
            self.call('move', item=key, tier=tier)
        self.assertEqual(self.open([1, 2, 3])['rows']['S'], ['1'])
        self.assertEqual(self.open([1, 2, 3], saved)['rows']['S'], ['3'])
        self.assertEqual(self.open([1, 2, 3], saved)['rows']['F'], ['1'])
        found = self.call('rankContext', item='1')['lists']
        self.assertEqual(found[0]['id'], 'all')
        self.assertEqual([(x['id'], x['tier'], x['rank'], x['population']) for x in found[1:]],
                         [(saved, 'F', 2, 2), (MAIN['scenes'], 'S', 1, 3)])
        self.assertEqual(found[1]['name'], 'Films')

    def test_unsorted_is_a_built_in_list_that_scores_like_any_other(self):
        self.open(['1', '2'], signature='{"rest":[]}', view='rest')
        self.call('move', item='1', tier='S')
        self.assertEqual(self.store.ordered('scenes', 'rest', 'S'), ['1'])
        self.assertIn('1', self.call('scores')['scores'])
        context = self.call('rankContext', item='1')
        self.assertIn('Unsorted', [row.get('name') for row in context['lists']])
        self.assertEqual([c['id'] for c in context['choices'] if c.get('rest')], ['rest'])

    def test_scores_fall_in_tier_bands_weighted_by_list_size(self):
        self.open([1, 2, 3])
        for key, tier in [('1', 'F'), ('2', 'F'), ('3', 'F')]:
            self.call('move', item=key, tier=tier)
        # F's band is 4.0–5.0.
        self.assertEqual(self.call('scores')['scores'], {'1': 48, '2': 45, '3': 42})
        saved = self.call('saveView', name='Pair', filters={})['id']
        self.open([1, 3], saved)
        self.call('move', item='3', tier='S')
        self.call('move', item='1', tier='A')
        self.assertEqual(self.call('scores')['scores'], {'1': 63, '2': 45, '3': 63})

    def test_an_order_within_one_tier_changes_the_score(self):
        self.open([1, 2])
        self.call('move', item='1', tier='S')
        self.call('move', item='2', tier='S')
        first = self.call('scores')['scores']
        self.call('move', item='2', tier='S', anchor='1')
        self.assertEqual(self.call('scores')['scores'], {'1': first['2'], '2': first['1']})

    def rank_list(self, view, tier, **args):
        rev = self.store.tiers('scenes')[0]
        return self.call('rankList', view=view, tier=tier, rev=rev, **args)

    def test_ranked_lists_weigh_by_strength_instead_of_size(self):
        saved = self.call('saveView', name='Minor', filters={})['id']
        self.open([1, 2])
        self.call('move', item='1', tier='S')
        self.call('move', item='2', tier='F')
        self.open([1, 3], saved)
        self.call('move', item='1', tier='D')
        by_size = self.call('scores')['scores']
        self.assertEqual(self.call('listBoard')['strengths'], {})
        with self.store.db:
            self.store.db.execute("INSERT INTO list_boards VALUES('scenes',?)", (tiers.encode(
                [dict(tiers.LIST_DEFAULTS[0], low=99), dict(tiers.LIST_DEFAULTS[5], low=29)]),))
        result = self.rank_list(MAIN['scenes'], 'S')
        self.rank_list(saved, 'F')
        self.assertEqual(result['strengths'], {MAIN['scenes']: 100})
        strengths = self.call('listBoard')['strengths']
        self.assertEqual(strengths, {MAIN['scenes']: 100, saved: 99})
        self.assertNotEqual(self.call('scores')['scores'], by_size)

    def test_a_weak_list_cannot_take_an_item_far_from_the_middle(self):
        other = self.call('saveView', name='Minor', filters={})['id']
        with self.store.db:
            # Each list's only card lands on its band's midpoint: 95 and 50.
            self.store.db.execute("UPDATE boards SET tiers=? WHERE kind='scenes'", (tiers.encode(
                [dict(id='S', name='S', color='#ff0000', low=90),
                 dict(id='D', name='D', color='#00ff00', low=10),
                 dict(id='F', name='F', color='#0000ff', low=0)]),))
        self.open([1])
        self.call('move', item='1', tier='S')
        value = lambda: self.store.values('scenes')['1']
        self.assertEqual(value(), 95)
        self.rank_list(other, 'S')
        # An unplaced list counts at 60%, around the middle of 0–100.
        self.assertAlmostEqual(value(), 50 + .6 * 45)
        self.rank_list(MAIN['scenes'], 'S')
        self.assertAlmostEqual(value(), 50 + .925 * 45)
        self.open([1], other)
        self.call('move', item='1', tier='D')
        strong, weak = 1.0, .925
        self.rank_list(MAIN['scenes'], 'S', anchor=other)
        self.assertEqual(self.call('listBoard')['rows']['S'], [MAIN['scenes'], other])
        self.assertAlmostEqual(value(), (strong * (50 + strong * 45) + weak * 50) / (strong + weak))

    def test_list_places_survive_tier_edits_and_leave_with_their_list(self):
        saved = self.call('saveView', name='Gone', filters={})['id']
        self.rank_list('rest', 'F')
        rev = self.rank_list(saved, 'F')['rev']
        self.assertRaises(ValueError, self.call, 'rankList', view=saved, tier='S', rev=rev - 1)
        keep = tiers.LIST_DEFAULTS[:5]
        self.assertRaises(ValueError, self.call, 'configureLists', tiers=keep, rev=rev)
        board = self.call('configureLists', tiers=keep, destinations={'F': 'D'}, rev=rev)
        self.assertEqual(board['rows']['D'], ['rest', saved])
        self.call('deleteView', id=saved, view=MAIN['scenes'])
        self.assertEqual(self.call('listBoard')['rows']['D'], ['rest'])
        self.assertEqual(self.call('listBoard', kind='performers')['strengths'], {})

    def test_a_copied_list_waits_for_its_first_open_to_drop_outsiders(self):
        self.open([1, 2, 3])
        for key in '123':
            self.call('move', item=key, tier='A')
        copy = self.call('saveView', name='Some', filters={'q': 'x'}, fromView=MAIN['scenes'])['id']
        pending = self.call('scores')
        self.assertEqual(pending['pending'], ['Some'])
        self.assertEqual([x.get('name') for x in self.call('rankContext', item='1')['lists']], [None, 'Main'])
        self.assertEqual(self.open([1, 3], copy, signature='{"q":"x"}')['rows']['A'], ['1', '3'])
        self.assertEqual(self.call('scores')['pending'], [])
        self.assertEqual(self.open([1, 2, 3])['rows']['A'], ['1', '2', '3'])

    def test_a_new_list_starts_empty_and_deleting_it_drops_its_ranking(self):
        self.open([1, 2])
        self.call('move', item='1', tier='A')
        saved = self.call('saveView', name='Fresh', filters={})['id']
        self.assertEqual(self.open([1, 2], saved)['rows']['A'], [])
        self.call('move', item='2', tier='S')
        self.call('deleteView', id=saved, view=MAIN['scenes'])
        self.assertIsNone(self.store.one('SELECT 1 FROM placements WHERE view=?', saved))

    def test_the_shared_ranking_of_an_older_database_is_copied_into_every_list(self):
        path = self.path.with_name('shared.sqlite3')
        db = sqlite3.connect(path)
        db.executescript("""
            CREATE TABLE placements(kind TEXT, item TEXT, tier TEXT, pos INTEGER, PRIMARY KEY(kind,item));
            CREATE INDEX ordering ON placements(kind,tier,pos);
            CREATE TABLE inactive_placements(kind TEXT, item TEXT, PRIMARY KEY(kind,item));
            CREATE VIEW active_placements AS SELECT * FROM placements;
            CREATE TABLE views(id TEXT PRIMARY KEY, kind TEXT, name TEXT, filters TEXT, folder TEXT);
            INSERT INTO views VALUES('v','scenes','Studio','{"q":"a"}',NULL);
            INSERT INTO placements VALUES('scenes','1','S',1),('scenes','2','A',1);
            PRAGMA user_version=1;
        """)
        db.close()
        store = tiers.Store(path)
        self.addCleanup(store.db.close)
        self.assertTrue(path.with_name('shared.sqlite3.v1-backup').exists())
        # The shared ranking becomes a list of its own, so "All" can be calculated.
        general = store.one("SELECT id FROM views WHERE name='General'")[0]
        self.assertTrue(path.with_name('shared.sqlite3.all-backup').exists())
        self.assertEqual(store.ordered('scenes', general, 'S'), ['1'])
        self.assertEqual(store.ordered('scenes', 'v', 'A'), ['2'])
        board = store.request(dict(kind='scenes', op='open', view='v', ids=['2', '3'], signature='{"q":"a"}'))
        self.assertEqual((board['rows']['S'], board['rows']['A'], board['hand']), ([], ['2'], ['3']))
        store.db.close()
        again = tiers.Store(path)
        self.addCleanup(again.db.close)
        self.assertEqual(again.ordered('scenes', general, 'S'), ['1'])

    def test_saved_boards_get_bands_and_bad_cutoffs_are_refused(self):
        self.store.db.execute("UPDATE boards SET tiers=? WHERE kind='scenes'", (tiers.encode(
            [dict(id=n, name=n, color='#ffffff') for n in ('S+', 'S', 'A')]),))
        self.store.db.execute("UPDATE boards SET tiers=? WHERE kind='studios'", (tiers.encode(
            [dict(id=n, name=n, color='#ffffff') for n in ('Keep', 'Bin')]),))
        self.store.db.commit()
        again = tiers.Store(self.path)
        self.addCleanup(again.db.close)
        self.assertEqual([t['low'] for t in again.tiers('scenes')[1]], [95, 90, 80])
        self.assertEqual([t['low'] for t in again.tiers('studios')[1]], [50, 0])
        rows = again.tiers('scenes')[1]
        for bad in [96, 100, -1, None, 1.5]:
            with self.assertRaises(ValueError):
                tiers.validate_tiers([rows[0], dict(rows[1], low=bad)])

    def test_cards_show_their_standing_among_everything_scored(self):
        self.assertEqual(self.call('cardTiers', ids=['1']), dict(ranked=False, cards={}))
        saved = self.call('saveView', name='Films', filters={})['id']
        ids = list(range(1, 21))
        self.open(ids)
        for key in ids:
            self.call('move', item=key, tier='A')
        self.open(ids, saved)
        self.call('move', item='1', tier='S')
        before = list(self.store.db.iterdump())
        self.store.db.execute('PRAGMA query_only=ON')
        try:
            found = self.call('cardTiers', ids=['1', 1, 2, 20, 44])
            cards = found['cards']
            self.assertTrue(found['ranked'])
            self.assertEqual(set(cards), {'1', '2', '20'})
            self.assertEqual((cards['1']['band'], cards['1']['lists'], cards['1']['rank'], cards['1']['total']), ('S', 2, 1, 20))
            self.assertEqual((cards['2']['band'], cards['2']['lists']), ('A', 1))
            self.assertEqual(cards['20']['band'], 'A')
            self.assertEqual(cards['20']['score'], self.call('scores')['scores']['20'])
            for bad in [[], [0], ['2x'], '1', None, [1] * 501]:
                with self.assertRaises(ValueError):
                    self.call('cardTiers', ids=bad)
        finally:
            self.store.db.execute('PRAGMA query_only=OFF')
        self.assertEqual(list(self.store.db.iterdump()), before)

    def test_detail_placement_appends_without_a_session_and_undo_restores_order(self):
        for kind in ('scenes', 'performers', 'studios'):
            self.kind = kind
            for rev, key in enumerate([3, 1, 2]):
                result = self.call('setTier', item=key, tier='A', rev=rev)
                self.assertEqual((result['rev'], result['tier']), (rev+1, 'A'))
                self.assertIn(result['score'], range(1, 101))
            self.assertEqual(self.call('setTier', item=1, tier='A', rev=3), dict(rev=3, tier='A'))
            self.assertEqual(self.store.ordered(kind, MAIN[kind], 'A'), ['3', '1', '2'])
            self.assertIsNone(self.store.one('SELECT 1 FROM sessions WHERE kind=?', kind))
            with self.assertRaisesRegex(ValueError, 'board changed'):
                self.call('setTier', item=1, tier='B', rev=2)
            with self.assertRaisesRegex(ValueError, 'Unknown tier'):
                self.call('setTier', item=1, tier='', rev=3)
            self.assertEqual(self.call('setTier', item=1, tier='B', rev=3)['rev'], 4)
            self.assertEqual(self.call('setTier', item=1, tier=None, rev=4), dict(rev=5, tier=None))
            self.open([1, 2, 3], kind=kind)
            self.assertEqual(self.board['hand'], ['1'])
            self.assertEqual(self.call('undo')['hand'], [])
            self.assertEqual(self.store.ordered(kind, MAIN[kind], 'B'), ['1'])
            self.call('undo')
            self.assertEqual(self.store.ordered(kind, MAIN[kind], 'A'), ['3', '1', '2'])
            self.assertEqual(self.call('undo')['hand'], ['2'])

    def test_detail_placement_respects_the_current_hand_and_skipped_cards_on_reopen(self):
        ids = range(1, 51)
        self.open(ids)
        current, skipped, keep, *rest = self.board['hand']
        self.call('skip', item=skipped)
        self.call('skip', item=keep)
        before = tuple(self.store.one("SELECT * FROM sessions"))
        place = self.call('setTier', item=current, tier='S')
        self.call('setTier', item=skipped, tier='S', rev=place['rev'])
        self.assertEqual(tuple(self.store.one("SELECT * FROM sessions")), before)
        with self.assertRaisesRegex(ValueError, 'changed'):
            self.call('move', item=current, tier='F')
        reopened = self.open(ids)
        self.assertEqual(reopened['rows']['S'], [current, skipped])
        self.assertEqual(reopened['hand'], rest)
        self.assertEqual(reopened['skipped'], 1)
        self.assertEqual(reopened['remaining'], 25)

    def test_rank_link_cannot_overwrite_a_list_edited_while_matching(self):
        saved = self.call('saveView', name='Films', filters={'q': 'new', 'played': 'yes'})['id']
        self.view = saved
        signature = '{"played":"yes","q":"new"}'
        self.call('open', ids=[2, 3], signature=signature, fromRank=True)
        self.call('move', item='2', tier='A')
        self.call('skip', item='3')
        for deleted in (False, True):
            if deleted:
                self.call('deleteView', id=saved)
            before = list(self.store.db.iterdump())
            result = self.call('open', ids=[1, 2], signature='{"q":"old"}', fromRank=True)
            self.assertEqual(result, {'staleView': True})
            self.assertEqual(list(self.store.db.iterdump()), before)

    def test_editing_inherits_sort_without_touching_saved_hand_and_skips(self):
        ids = list(range(1, 50))
        saved = self.call('saveView', name='Saved', filters={})['id']
        self.open(ids, saved)
        current = dict(ids=ids, order='title', signature='{}')
        self.call('sort', **current)
        original = self.call('skip', item='1')
        self.open(ids, 'draft', signature='old')
        self.call('sort', ids=ids, order='-rating', signature='old')
        edited = self.call('open', ids=ids[1:], orderFrom=saved, order='title', signature='edited')
        self.assertEqual(edited['hand'][0], '2')
        self.assertEqual(edited['order'], 'title')
        self.call('skip', item='2')
        self.view = saved
        restored = self.call('open', **current)
        self.assertEqual(restored['hand'], original['hand'])
        self.assertEqual(restored['skipped'], 1)
        self.assertEqual(self.call('unskip', **current)['hand'][0], '1')

    def test_sizes_and_resume(self):
        for kind,n in [('scenes',11310),('performers',3776),('studios',1600),('scenes',50000)]:
            ids = range(1,n+1)
            view='draft' if n==50000 else MAIN['scenes']
            board = self.open(ids,view,kind)
            self.assertEqual(len(board['hand']),25)
            self.assertEqual(board['remaining'],n-25)
            self.assertEqual(self.open(ids,view,kind)['hand'],board['hand'])
            next_page = self.call('next',ids=list(ids),signature='{}')
            self.assertFalse(set(board['hand']) & set(next_page['hand']))
            self.assertEqual(next_page['skipped'],25)
            self.assertEqual(next_page['remaining'],n-50)

    def test_upcoming_is_a_peek_and_survives_moves_skips_and_back(self):
        ids = list(range(1, 58))
        for kind in ('scenes', 'performers', 'studios'):
            for view, order in [(MAIN['scenes'], ''), ('draft', '-rating')]:
                args = dict(ids=ids, signature='{}', order=order)
                board = self.open(ids, view, kind)
                if order:
                    board = self.call('sort', **args)
                self.assertEqual(len(board['upcoming']), 25)
                self.assertFalse(set(board['hand']) & set(board['upcoming']))
                self.assertEqual(board, self.call('open', **args))
                self.call('move', item=board['hand'][0], tier='S')
                self.call('skip', item=board['hand'][1])
                second = self.call('next', **args)
                self.assertEqual(second['hand'], board['upcoming'])
                self.assertEqual(second['skipped'], 24)
                self.assertEqual(len(second['upcoming']), second['remaining'])
                previous = self.call('unskip', **args)
                self.assertEqual(previous['upcoming'], second['hand'])
                self.assertEqual(self.call('next', **args)['hand'], second['hand'])
                last = self.call('next', **args)
                self.assertEqual(last['hand'], second['upcoming'])
                self.assertEqual(last['upcoming'], [])

    def test_upcoming_never_overrides_changed_matches(self):
        ids = list(range(1, 61))
        self.open(ids)
        first = self.call('sort', ids=ids, signature='{}', order='title')
        self.assertEqual(first['upcoming'][0], '26')
        ids.remove(26)
        second = self.call('next', ids=ids, signature='{}', order='title')
        self.assertEqual(second['hand'][0], '27')
        self.assertNotIn('26', second['hand'])

    def test_all_is_calculated_from_every_list_and_cannot_be_ranked_on(self):
        saved = self.call('saveView', name='Films', filters={})['id']
        self.open([1, 2, 3])
        self.call('move', item='1', tier='B')
        self.call('move', item='2', tier='S')
        self.open([1, 2, 3], saved)
        self.call('move', item='3', tier='A')
        changes = self.store.db.total_changes
        board = self.open([1, 2, 3], 'all')
        self.assertEqual({tier: keys for tier, keys in board['rows'].items() if keys},
                         {'S': ['2'], 'A': ['3'], 'B': ['1']})
        self.assertEqual(board['scores'], self.call('scores')['scores'])
        self.assertEqual((board['hand'], board['remaining']), ([], 0))
        snap = self.call('library', snapshot=True, view='all')['snapshot']
        self.assertEqual(snap['rows'], board['rows'])
        self.assertNotIn('generation', snap)
        self.assertEqual(self.store.db.total_changes, changes)
        for op, opts in [('move', dict(item='1', tier='S')), ('undo', {}), ('next', {}),
                         ('setTier', dict(item='1', tier='S', view='all'))]:
            with self.assertRaisesRegex(ValueError, 'calculated'):
                self.call(op, ids=[1], signature='{}', **opts)

    def test_sort_redraws_from_full_pool_preserving_ranks_and_skips(self):
        ids = [str(n) for n in range(60, 0, -1)]
        first = self.open(ids)
        ranked, skipped = first['hand'][:2]
        self.call('move', item=ranked, tier='A')
        self.call('skip', item=skipped)
        waiting = [k for k in ids if k not in (ranked, skipped)]
        args = dict(order='-o_counter', ids=ids, signature='{}')
        ordered = self.call('sort', **args)
        self.assertEqual(ordered['hand'], waiting[:25])
        self.assertEqual(ordered['remaining'], len(waiting)-25)
        self.assertEqual(ordered['skipped'], 1)
        self.assertEqual(ordered['rows']['A'], [ranked])
        self.assertEqual(ordered['undo']['item'], ranked)
        self.assertEqual(self.call('library')['orders'], {MAIN['scenes']: '-o_counter'})
        self.assertEqual(self.call('library', kind='performers')['orders'], {})
        with self.assertRaisesRegex(ValueError, 'Candidate order changed'):
            self.open(ids)
        with self.assertRaisesRegex(ValueError, 'Invalid candidate order'):
            self.call('sort', order='scenes_count', ids=ids, signature='{}')
        self.assertEqual(self.call('open', **args), ordered)
        second = self.call('next', **args)
        self.assertEqual(second['hand'], waiting[25:50])
        self.assertEqual(second['skipped'], 26)
        self.assertEqual(self.call('open', **args), second)
        ascending = self.call('sort', order='o_counter', ids=ids[::-1], signature='{}')
        self.assertEqual(ascending['hand'], waiting[::-1][:25])
        shuffled = self.call('sort', order='', ids=ids, signature='{}')
        self.assertEqual(shuffled['skipped'], 26)
        self.assertTrue(set(shuffled['hand']).issubset(waiting[25:]))
        self.assertEqual(self.open(ids), shuffled)

    def test_play_time_order_persists_on_scene_and_performer_boards(self):
        ids = ['2', '3', '1']
        for kind in ('scenes', 'performers'):
            self.open(ids, kind=kind)
            for order, expected in [('-play_duration', ids), ('play_duration', ids[::-1])]:
                args = dict(ids=expected, order=order, signature='{}')
                self.assertEqual(self.call('sort', **args)['hand'], expected)
                self.assertEqual(self.call('library')['orders'][self.view], order)
                self.assertEqual(self.call('open', **args)['hand'], expected)

    def test_sorted_revisit_respects_order_after_individual_skips(self):
        ids = ['4', '3', '2', '1']
        self.open(ids)
        args = dict(ids=ids, order='-play_count', signature='{}')
        self.call('sort', **args)
        self.call('skip', item=2)
        gen = self.call('skip', item=3)['generation']
        self.assertEqual(self.call('open', **args)['generation'], gen)
        self.assertEqual(self.call('next', **args)['skipped'], len(ids))
        self.assertEqual(self.call('next', **args)['hand'], ids)

    def test_legacy_folder_upgrade_and_nested_move_boundaries(self):
        path = self.path.with_name('old.sqlite3')
        db = sqlite3.connect(path)
        with db:
            db.execute("CREATE TABLE folders(id TEXT PRIMARY KEY, kind TEXT, name TEXT)")
            db.execute("INSERT INTO folders VALUES('old','scenes','Legacy')")
            db.execute("PRAGMA user_version=1")
        db.close()
        store = tiers.Store(path)
        self.addCleanup(store.db.close)

        def call(op, kind='scenes', **args):
            return store.request(dict(op=op, kind=kind, **args))

        self.assertIsNone(call('library')['folders'][0]['parent'])
        parent = call('saveFolder', name='Collection', folder='old')['id']
        child = call('saveFolder', name='Nested', folder=parent)['id']
        other = call('saveFolder', kind='performers', name='Other')['id']
        a = call('saveView', name='A', filters={}, folder=parent)['id']
        b = call('saveView', name='B', filters={}, folder=child)['id']
        c = call('saveView', kind='performers', name='C', filters={}, folder=other)['id']
        with self.assertRaisesRegex(ValueError, 'inside itself'):
            call('moveItems', folders=['old'], folder=child)
        with self.assertRaisesRegex(ValueError, 'Unknown folder'):
            call('moveItems', folders=[parent], folder=other)
        with self.assertRaisesRegex(ValueError, 'Unknown tier list'):
            call('moveItems', folders=[child], views=[a, c])
        before = call('library')
        self.assertEqual([x['folder'] for x in before['views']], [parent, child, other])
        self.assertEqual(next(x for x in before['folders'] if x['id']==child)['parent'], parent)
        promoted = call('deleteFolder', id=parent)
        self.assertEqual([x['folder'] for x in promoted['views']], ['old', child, other])
        self.assertEqual(next(x for x in promoted['folders'] if x['id']==child)['parent'], 'old')
        moved = call('moveItems', folders=[child], views=[a], folder='')
        self.assertIsNone(next(x for x in moved['folders'] if x['id']==child)['parent'])
        self.assertEqual({x['id']:x['folder'] for x in moved['views']}, {a:None, b:child, c:other})

    def test_folder_move_and_inline_rename_keep_filters_and_ordered_batch(self):
        ids = list(range(1, 41))
        self.open(ids, view='draft', kind='performers')
        args = dict(ids=ids, signature='{"q":"Alex"}', order='-scenes_count')
        ordered = self.call('sort', **args)
        self.view = self.call('saveView', name='Test', filters={'q': 'Alex'}, fromView='draft',
                              signature=args['signature'])['id']
        folder = self.call('saveFolder', name='Folder')['id']
        wrong = self.call('saveFolder', kind='scenes', name='Other')['id']
        self.assertEqual(self.call('open', **args)['hand'], ordered['hand'])
        self.call('skip', item=1)
        before = self.call('open', **args)
        self.call('moveView', id=self.view, folder=folder)
        result = self.call('renameView', id=self.view, name='  Renamed  ')
        self.assertEqual([v for v in result['views'] if v['id'] not in MAIN.values()], [dict(id=self.view, name='Renamed', kind='performers',
                                                filters={'q': 'Alex'}, folder=folder)])
        self.assertEqual(result['orders'][self.view], args['order'])
        with self.assertRaisesRegex(ValueError, 'Unknown folder'):
            self.call('moveView', id=self.view, folder=wrong)
        with self.assertRaisesRegex(ValueError, 'Use a name'):
            self.call('renameView', id=self.view, name=' ')
        root = self.call('moveView', id=self.view, folder=None)
        self.assertIsNone(root['views'][0]['folder'])
        self.store.db.close()
        self.store = tiers.Store(self.path)
        self.assertEqual(self.call('open', **args), before)
        self.assertNotIn(self.view, self.call('deleteView', id=self.view)['orders'])

    def test_undo_skip_and_previous_batch_survive_restart(self):
        ids = list(range(1, 81))
        args = dict(ids=ids, signature='{}')
        first = self.open(ids)['hand']
        self.call('move', item=first[0], tier='S')
        self.assertEqual(self.call('skip', item=first[5])['back'], 'single')
        self.assertEqual(self.call('unskip', **args)['hand'], first[1:])
        self.call('skip', item=first[5])
        second = self.call('next', **args)
        third = self.call('next', **args)
        self.assertEqual(third['back'], 'batch')
        self.store.db.close()
        self.store = tiers.Store(self.path)
        self.assertEqual(self.open(ids)['hand'], third['hand'])
        self.assertEqual(self.call('unskip', **args)['hand'], second['hand'])
        back = self.call('unskip', **args)
        self.assertEqual(back['back'], 'single')
        self.assertEqual(back['hand'], first[1:5]+first[6:])
        restored = self.call('unskip', **args)
        self.assertEqual(restored['hand'], first[1:])
        self.assertEqual(restored['skipped'], 0)
        self.assertEqual(restored['rows']['S'], first[:1])
        self.assertEqual(self.call('next', **args)['hand'], second['hand'])
        self.assertEqual(self.call('next', **args)['hand'], third['hand'])

    def test_unskip_rechecks_matches_generation_and_global_placements(self):
        ids = [str(n) for n in range(1, 60)]
        args = dict(ids=ids, signature='{}', order='title')
        self.open(ids)
        self.call('sort', **args)
        self.call('skip', item='5')
        second = self.call('next', **args)
        other = self.call('saveView', name='Other', filters={})['id']
        self.open(['1'], view=other)
        self.call('move', item='1', tier='A')
        self.view = MAIN['scenes']
        self.call('open', **args)
        with self.assertRaisesRegex(ValueError, 'another tab'):
            self.call('unskip', generation=second['generation']-1, **args)
        args['ids'] = ids[2:]
        first = self.call('unskip', **args)
        self.assertEqual(first['hand'], ids[2:4]+ids[5:25])
        self.assertEqual(first['skipped'], 1)
        self.assertEqual(self.call('unskip', **args)['hand'], ids[2:25])
        self.assertEqual(self.call('next', **args)['hand'], ids[25:50])

    def test_unskip_on_legacy_sessions_copy_and_filter_change(self):
        ids = list(range(1, 40))
        first = self.open(ids, 'draft')['hand']
        args = dict(ids=ids, signature='{}')
        self.call('next', **args)
        self.store.db.execute('DELETE FROM skip_history')
        self.store.db.commit()
        legacy = self.call('open', **args)
        self.assertEqual(legacy['back'], 'batch')
        copy = self.call('saveView', name='Copy', filters={}, fromView='draft', signature='{}')['id']
        self.open(ids, view=copy)
        self.assertEqual(self.call('unskip', **args)['hand'], first)
        self.assertEqual(self.open(ids, 'draft')['skipped'], 25)
        self.assertIsNone(self.open(ids, 'draft', signature='new')['back'])

    def test_skip_and_new_matches(self):
        ids = list(range(1,28))
        b = self.open(ids)
        first = b['hand'][0]
        self.call('skip',item=first)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertIn('28', b['hand'])
        self.assertEqual(len(b['hand']),3)
        self.assertEqual(b['skipped'],25)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertEqual(b['hand'],[])
        self.assertEqual(b['skipped'],28)
        b = self.call('next',ids=ids+[28],signature='{}')
        self.assertEqual(b['hand'][0],first)
        self.assertEqual(b['remaining'],3)

    def test_lists_keep_their_own_order_and_undo(self):
        ids = [1,2,3,4,5]
        self.open(ids)
        for k in (1,2,3):
            self.call('move',item=k,tier='A')
        view = self.call('saveView',name='Studio',filters={})['id']
        b = self.open([3,4],view=view)
        self.assertEqual(sorted(b['hand']),['3','4'])
        self.assertIsNone(b['undo'])
        with self.assertRaisesRegex(ValueError,'Nothing to undo'):
            self.call('undo')
        self.call('move',item=4,tier='A')
        self.assertEqual(self.open(ids)['rows']['A'],['1','2','3'])
        self.call('undo')
        self.assertEqual(self.open(ids)['rows']['A'],['1','2'])
        self.assertEqual(self.open([3,4],view=view)['rows']['A'],['4'])
        self.assertEqual(self.open(ids,kind='performers')['rows']['A'],[])

    def test_repeated_same_gap(self):
        ids = list(range(1,103))
        self.open(ids)
        self.call('move',item=self.board['hand'][0],tier='B')
        last = self.store.ordered('scenes', MAIN['scenes'],'B')[0]
        ordered=[last]
        while self.board['hand']:
            key=self.board['hand'][0]
            self.call('move',item=key,tier='B',anchor=last)
            ordered.insert(-1,key)
            if not self.board['hand']:
                self.call('next',ids=ids,signature='{}')
        self.assertEqual(self.store.ordered('scenes', MAIN['scenes'],'B'),ordered)

    def test_stale_and_rollback(self):
        b = self.open([1,2,3])
        self.call('move',item=1,tier='A')
        with self.assertRaisesRegex(ValueError,'another tab'):
            self.call('move',item=2,tier='A',rev=b['rev'])
        with self.assertRaisesRegex(ValueError,'placement'):
            self.call('move',item=1,tier='B',anchor='999')
        self.assertEqual(self.open([1,2,3])['rows']['A'],['1'])
        self.assertEqual(self.board['rev'],1)
        self.call('skip',item=2)
        with self.assertRaisesRegex(ValueError,'another tab'):
            self.call('move',item=3,tier='S',generation=b['generation'])

    def test_restart_and_view_save_preserves_current_batch(self):
        ids=range(1,80)
        b=self.open(ids,'draft')
        self.call('move',item=b['hand'][0],tier='F')
        batch=self.board['hand']
        folder=self.call('saveFolder',name='Collection')['id']
        view=self.call('saveView',name='Saved',folder=folder,filters={},fromView='draft',signature='{}')['id']
        self.store.db.close()
        self.store=tiers.Store(self.path)
        self.assertEqual(self.open(ids,view)['hand'],batch)
        self.assertEqual(self.call('deleteFolder',id=folder)['views'][0]['folder'],None)
        self.call('deleteView',id=view)
        self.assertEqual(self.open(ids)['rows']['F'],[b['hand'][0]])

    def test_compact_draws_keep_global_rows_and_check_revision(self):
        ids = list(range(1,65))
        first = self.open(ids)
        placed = first['hand'][0]
        self.call('move', item=placed, tier='S')
        args = dict(ids=ids, signature='{}', include_rows=False)
        with self.assertRaisesRegex(ValueError, 'another tab'):
            self.call('next', rev=first['rev'], **args)
        for op in ['next','unskip','sort']:
            result = self.call(op, **args)
            self.assertNotIn('rows', result)
            self.assertNotIn('tiers', result)
            self.assertNotIn(placed, result['hand'])
            loaded = self.open(ids)
            self.assertEqual(loaded['rows']['S'], [placed])
            self.assertEqual(loaded['hand'], result['hand'])
            self.assertEqual(loaded['remaining'], result['remaining'])

    def test_custom_tiers(self):
        b=self.open([1,2])
        self.call('move',item=1,tier='S')
        plus=dict(id='plus',name='S+',color='#ffeedd',low=95)
        double=dict(id='double',name='S++',color='#ffeedd',low=98)
        ranks=[double,plus]+b['tiers']
        self.assertEqual(self.call('configure',tiers=ranks)['rows']['S'],['1'])
        with self.assertRaisesRegex(ValueError,'destination'):
            self.call('configure',tiers=ranks[:2]+ranks[3:])
        after=self.call('configure',tiers=ranks[:2]+ranks[3:],destinations={'S':'plus'})
        self.assertEqual(after['rows']['plus'],['1'])
        self.assertIsNone(after['undo'])
        with self.assertRaises(ValueError):
            self.call('configure',tiers=[plus,*ranks])
        other = self.call('saveView',name='Other',filters={})['id']
        self.open([1,2],other)
        self.call('move',item=2,tier='C')
        self.open([1,2])
        keep=[t for t in after['tiers'] if t['id']!='C']
        with self.assertRaisesRegex(ValueError,'destination'):
            self.call('configure',tiers=keep)
        self.call('configure',tiers=keep,destinations={'C':'B'})
        self.assertEqual(self.open([1,2],other)['rows']['B'],['2'])

    def test_empty_and_newly_available(self):
        self.assertEqual(self.open([])['hand'],[])
        self.assertEqual(self.open(['3','3'])['hand'],['3'])
        self.call('move',item=3,tier='B')
        self.assertEqual(self.open([3,5])['hand'],['5'])
        self.assertEqual(self.open([3,5,7])['hand'],['5'])
        self.assertEqual(self.board['remaining'],1)
