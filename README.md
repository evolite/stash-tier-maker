# Tier Maker for Stash

[![Tests](https://github.com/evolite/stash-tier-maker/actions/workflows/tests.yml/badge.svg)](https://github.com/evolite/stash-tier-maker/actions/workflows/tests.yml)

Rank scenes, performers and studios by dragging native Stash cards into tiers. Every tier list has its own placements, so a scene can be S in one list and C in another. Stash ratings come from the tier an item is in and its place inside that tier.

Started from [UnauthorizedWorks/stash-plugins](https://github.com/UnauthorizedWorks/stash-plugins), which keeps one shared ranking and gives each tier a fixed rating range.

## Install

In Stash, open **Settings → Plugins → Available Plugins → Add Source** and add my [plugin index](https://github.com/evolite/stash-index):

```text
https://evolite.github.io/stash-index/index.yml
```

Install **Tier Maker**, reload plugins and refresh the browser to see it in the main navigation.

It's built for Stash 0.32 on Linux or macOS 13+ (x86-64 or ARM64). The Stash process needs `python3` 3.10+ with SQLite, `sh`, `uname`, and permission to write and execute files in its plugin directory. With Docker, check these inside the container.

## Browse your library

The main link opens the library. **Scenes** and **Performers** each have their own folders, tier lists and link to the full board. Use **+** in a section to create a tier list in the current folder. Opening the library leaves both candidate batches untouched.

- The sidebar starts in **Tree** and home starts in **Covers**. Switch either pane with its top-left menu. The browser remembers each choice separately for Tier Maker. Drag the sidebar divider to resize it, double-click to reset it, or focus it and use the arrow keys.
- Covers places folders and tier lists together in each section. Click a folder to browse it, or expand it in place with its chevron. Search finds saved names and filter entities across subfolders. The sort arrow reverses name order, keeping folders first.
- Use the folder-plus button to create a folder or **… → New subfolder** to nest one. Drag folders and tier lists between panes within the same section. Drop on a folder or breadcrumb, or use **… → Move…**. Select multiple entries with Ctrl or Command, or use Shift for a range. Removing a folder moves its immediate contents up one level.
- Artwork uses up to four local images in Covers and two in Tree. Performers come first, followed by studios and tags. Missing performers and studios have placeholders. Tags without images are skipped.

## Rank items

- Create a tier list, or open one. Existing ratings do not seed the board. The bottom strip starts with up to 25 random unplaced matches.
- An item's own page offers only the tier lists whose filters match it.
- **Unsorted** is a built-in list under each section. It offers whatever no other list's filters match, so every item has a list to be ranked on. What you rank there stays there, even if a later list matches it too.
- **All scenes**, **All performers** and **All studios** are calculated from your lists: every ranked item sits in the tier its combined score reaches, best first. They can't be ranked on. **Review ratings…** there applies everything.
- When you return to either full board, your saved tiers and unfinished batch appear while Stash checks for changes. You can preview tiles and drag loaded items during this check. Counts, sorting, new batches and rating review become available once matching finishes.
- Use **Sort by** to draw the first 25 from the full matching pool. Both boards support O-count, play count, play time, Stash rating and date added. **Play time** uses recorded playback time. For performers it adds up the time played across all their scenes, including shared scenes. Performers also support scene count and name. Scenes also support title, release date and last played. The arrow reverses the order. Each tier list remembers its sort, and changing the order keeps skipped items deferred.
- Each candidate shows its sort value in the draggable header. Play time is shown as hours, minutes and seconds. Performer play counts use distinct play timestamps across their scenes. Name and title sorts highlight the existing heading. Random has no sort value.
- Use the position buttons beside **Candidates** to dock cards on the left, bottom or right. In a narrow side panel these become one position picker. The toolbar shortens labels to stay on one row. Scroll the cards directly when the scroll arrows are hidden. Drag the divider to resize the panel. Side panels automatically fit more columns as you widen them. The browser remembers the side width and bottom height separately. Double-click the divider to reset it, or focus it and use the arrow keys to resize. Narrow boards temporarily use the bottom strip.
- A resized bottom tray fits as many equal-height rows as space allows, filling each column from top to bottom. Scroll inside a long description to see more.
- Drag a candidate by the title bar with the grip. The native card retains normal navigation and preview behavior. The most preferred item goes first, reading left to right and top to bottom. Drop on either side of a thumbnail to insert a card. Scroll near the board edge while dragging, or hover over a colored tier shortcut to jump there.
- Rows grow with their contents. Only tiles near the viewport are mounted. Use the size slider or collapse the candidate strip for more room.
- Click a ranked scene or performer to open its native Stash card. It stays open until you click outside it or press **Escape**. Clicking another tile switches the card.
- Hover over a ranked tile to see its score in this list, or over a tier label to see the scores it spans. Keyboard focus shows the same values.
- Each move saves immediately. Drag a tile back to the strip to unplace it. **Undo** reverses recent moves in the current tier list. A failed or conflicting save stops the queue. Reload to reconcile before continuing.
- Skip individual candidates with the forward icon. **Next 25** defers the rest and draws fresh matches. After the last batch, **Revisit skipped** starts another pass. A tier list resumes its own unfinished batch. Changes to the library enter the pool on refresh and between batches.
- While the tray is open, Tier Maker preloads one upcoming batch of cards and thumbnails. **Next 25** shows those cards immediately and rechecks Stash in the background. The batch can adjust if the library changed. Preloading alone never advances your saved position.
- **Undo skip** brings back the last card you skipped. **Previous batch** returns to the cards you left unranked when you advanced. Both actions keep placements intact and exclude items that no longer match. You can step back repeatedly until you start a new pass. Skips from older versions are grouped into batches of up to 25.

## Filter and save

Choose **New tier list** or the **+** beside Scenes or Performers. The name updates with the filters until you type your own. Choose **Use suggested name** to resume automatic naming. Select a folder and click **Create tier list** to save and open the new list with its own candidate batch.

Choose **Filters** to edit the current search. Click **Add filter** to choose a field or type to search. Each × removes one filter. When there are several, **Clear filters** removes them together. After editing a tier list, check **Use suggested name on save** to update its title the next time you save. Click a filter chip to edit its rule, × to remove it immediately, or **+N** to see rules that don't fit. The editor shows a live count of all matches, including ranked and skipped items. **Apply** opens the results on a temporary board. **Cancel** leaves the board alone.

Each field appears once. All rules must match. Use **between** for an inclusive range, enter a duration in seconds, `m:ss` or `h:mm:ss`, and enter ratings on Stash's 1–100 scale. Scene and performer boards have their own searchable field lists.

Use **+** to include and **−** to exclude a name. **Any** matches any included name and **All** requires every included name. Exclusions apply in either mode. Selecting a studio includes its branch. Remove individual children to narrow it down. Gender shortcuts in the performer picker narrow suggestions only. On performer boards, **Appears with** supports positive selections only. The **Gender** rule can combine several values, including **Not set**.

**Save** asks for a name and folder the first time, with an editable suggestion. On an existing tier list, it updates the filters in one click. Use **… → Save as…** to make a copy or **Revert changes** to reopen the saved results. If you leave a modified tier list, choose to save, discard the edits or keep editing.

Tier lists remember their query, placements and candidate progress. **All scenes**, **All performers** and **All studios** are lists too. A new list starts empty. **Save as…** copies the placements that match the new list's filters. Deleting a list deletes its placements and nothing else. An unsaved filter change ranks on the list you were editing.

Click the tier list title above the board to rename it. Press **Enter** or click away to save, or press **Escape** to cancel. Drop a tier list on its section heading, **All scenes** or **All performers** to return it to the top level.

## Links and browser history

Each board and tier list has a bookmarkable URL. Renaming a tier list or changing its folder keeps that URL. Refresh, Back and Forward restore the selected tier list. Use the main Tier Maker link to return to the library. A deleted tier list's link opens the corresponding full board.

The browser remembers whether you hid the sidebar and which folders you collapsed. Each tab keeps its own sidebar scroll position as you switch lists, refresh or return from other Stash pages.

Temporary searches include their filter values after `#` in the URL. Anyone with the link can read those values. Save the tier list to get a shorter URL containing only the board type and tier list ID.

## Card badges

Scene, performer and studio cards across Stash show each item's overall standing: the tier whose band its combined score falls in, the score, how far the Stash rating is behind it, and a dot for each list it is on, up to five. Click the badge for its tier and rank in every list. Items on no list show **?**.

## Rank your tier lists

**Rank lists**, under each section, ranks the tier lists themselves, Unsorted included. Drag a list into a tier, or back to **Not placed**. Click one to open it.

A list's tier and place give it a strength:

- A stronger list counts for more in an item's combined rating. List size no longer matters.
- Strength also limits how far from the middle a list can take an item. The middle is halfway between the lowest rating tier and 10. With the usual tiers, a 9.5 on a 30% list counts as 7.8, and a 4.5 counts as 6.3.
- Lists start as S 85–100%, A 70–85, B 55–70, C 40–55, D 25–40 and F 10–25. The leftmost list in a tier gets the top of its band. **Edit tiers** changes them.
- A list you have not placed counts at 60%.

Until you place a list, ratings work as before: bigger lists count more and nothing is pulled toward the middle. Stash ratings change only when you apply **Review ratings…** or rank an item from its own page. There is no undo here; drag the list back.

## Edit tiers and apply ratings

Use **Edit tiers** to change labels, colors and order. Tiers are shared by every list of the same kind. Removing a populated tier requires a destination. Editing tiers preserves placements and clears the move history.

Each tier has its own band of ratings: it starts at the tier's lowest rating and ends where the tier above begins. New boards use S 9.0, A 8.0, B 7.0, C 6.0, D 5.0 and F 4.0. Inside a tier, items run left to right from the top of the band to the bottom. Hover over a ranked tile to see its score within that list.

**Edit tiers** shows the bands and lets you change them. Editing only moves the bands beside the change:

- **Add above the top tier:** the two halve its band.
- **Add between two tiers:** their range is split three ways.
- **Add tier below:** it takes the room under the lowest rating, or half of the bottom band once that is 0.
- **Remove a tier:** its neighbors share its band. The top or bottom tier just gives its band up.
- **Reorder:** bands stay where they are.

An item's Stash rating averages its score from every list it is on, each list counting in proportion to its size, or to its strength once you [rank your tier lists](#rank-your-tier-lists).

**Review ratings…** previews those combined ratings: for everything ranked from **All**, or for just the list or tier you open it from. Only confirming the preview writes Stash ratings. Placing an item from its own page writes that item's rating; the others move only when you apply a review.

A list whose filters use ratings can lose items once new ratings are written: they stay ranked and counted, but the board hides them.

Tier Maker processes up to 20 changes at a time. It checks the board revision and current Stash ratings before each batch, skips conflicts, then reads back every submitted rating by ID. If verification fails it stops without retrying the write. Stash does not provide an atomic compare-and-set. Avoid simultaneous rating edits in other apps.

Keep the tab open during application. **Stop after this batch** lets any submitted batch finish verification and prevents the next write. Reopen the review to see what remains. Undo, unplacement and uninstall never reverse native rating writes.

## Storage, updates and removal

The plugin owns `data/tier-maker.sqlite3` and possible WAL sidecars. It stores local IDs, each list's order, tiers, recent moves, tier lists and session progress. It reads card metadata through the browser's Stash connection. Restoring into an unrelated Stash library with different IDs is unsupported.

The native relay starts this installation's Python worker on the first request. The worker reuses its SQLite connection over a private Unix socket in `.ipc/`. It exits when Stash stops, the backend changes, or ten idle minutes elapse. A request after a crash starts a fresh worker. The relay never automatically replays a submitted write.

From a clone of this repo, run `python3 scripts/backup.py /path/to/stash-tier-maker /path/to/new-backup.sqlite3` for a consistent SQLite snapshot. Keep backups outside the installation. Use **Installed Plugins** for updates while the board is idle.

### Coming from the original Tier Maker

This fork reads the original database. On first start it saves a copy as `data/tier-maker.sqlite3.v1-backup`, moves the shared ranking to a list called **General**, and gives every saved tier list the placements that match its filters. A list is trimmed to its matches the first time you open it, and doesn't count toward ratings before that. The original plugin can't read the upgraded database.

To migrate from a manual installation, back up the database and move the old plugin directory outside the plugins folder with Stash stopped. Restart Stash and install from the plugin source. To restore, stop Stash and put the backup in a clean `data/` directory as `tier-maker.sqlite3`. Never copy a live `.ipc/` directory.

For removal, close the board, back up your data and uninstall from **Installed Plugins**. To erase saved data, stop Stash and remove only the remaining `stash-tier-maker/` folder. Native ratings already written to Stash remain in your library.

## Development

[ui/index.tsx](ui/index.tsx) is the entry point. [ui/board/](ui/board/) is the board and candidate tray, [ui/shared/](ui/shared/) the library browser and filter editor, [backend/](backend/) the Python server and [runtime/](runtime/) its launcher and native relay.

With Node.js 24 and Python 3.13:

```sh
python3 -m venv .venv
. .venv/bin/activate
npm ci --ignore-scripts
python -m pip install -r requirements-build.txt
npm run build
npm test
```

`npm run build` makes the installable folder in `dist/stash-tier-maker/`, with relay binaries for all four platforms. Releases: [RELEASING.md](RELEASING.md). License: [WTFPL](LICENSE).
