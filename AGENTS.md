# Tier Maker

- UI in TSX under `ui/`, split by feature. Reuse the browser, folder, creation and filter controls in `ui/shared/`, and Stash's own components first.
- Follow Stash's theme, including custom ones. Keep the UI compact; check desktop and narrow layouts, keyboard use, and both numeric and star ratings.
- Each tier list keeps its own placements. Ratings are written only from Review ratings, or for the one item placed from its own page. Undo and removal leave ratings alone.
- Batch lookups, avoid per-card requests, and keep plugin work off Stash's first render.
- Keep the WTFPL license. Target Linux and macOS.
- Check with `npm run typecheck`, `npm run build` and `npm test`. Fixtures stay fictional: never commit real Stash records, paths, credentials or databases.
- Releases: [RELEASING.md](RELEASING.md).
