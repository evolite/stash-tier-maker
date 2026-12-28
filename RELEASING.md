# Releasing

1. Add the new version's section to `RELEASE_NOTES.md` (see the top of that file) and push.
2. Run the Release workflow: **Actions → Release → Run workflow**, and pick patch, minor or major. Or:
   `gh workflow run release.yml -R evolite/stash-tier-maker -f bump=patch`
3. It tags the version, bumps `stash-tier-maker.yml`, publishes the release and updates the plugin index. Then `git pull --ff-only`.

Never tag or bump versions by hand.
