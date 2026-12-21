# Releasing TraceDeck

TraceDeck is published to npm as one package, `tracedeck`, by the [Release workflow](../.github/workflows/release.yml). It uses npm trusted publishing: GitHub proves to npm which workflow is publishing, so no npm token is stored anywhere, and every version gets a provenance statement.

The workflow runs only for a tag that starts with `v` or when started by hand. It runs `pnpm verify`, packs the tarball, installs and starts it, checks that the tag matches the version, and only then publishes.

## Before the first release

### 1. Merge the pull requests

1. Open the first pull request ("Fix everything from the user test…"). Check that every CI job is green, read the changes and the screenshots in `docs/screenshots/review/`, then merge it.
2. Open the second pull request ("Launch prep…"). GitHub moves its base to `main` after the first merge; if it does not, click **Edit** next to the title and choose `main`. Wait for CI, then merge it.

### 2. Set up trusted publishing on npm

The name `tracedeck` was free on npm when this was written. Sign in at [npmjs.com](https://www.npmjs.com/) with the account that should own the package (two-factor authentication must be on).

If npm lets you add a trusted publisher before the package exists:

1. Go to the package settings for `tracedeck` (or the page npm offers for a new package), then **Trusted Publisher** → **GitHub Actions**.
2. Fill in exactly:
   - Organization or user: `taha-aamir-sheikh`
   - Repository: `tracedeck`
   - Workflow filename: `release.yml`
   - Environment name: `npm`
3. Save. npm does not check these values, and the setting expires if no publish uses it within 2 days, so publish soon after (step 3).

If npm only allows this for a package that already exists, publish 0.1.0 once by hand from a clean clone, then add the trusted publisher as above for every later version:

```sh
git clone https://github.com/taha-aamir-sheikh/tracedeck.git && cd tracedeck
pnpm install --frozen-lockfile
pnpm verify
pnpm pack:npm
node scripts/smoke-pack.mjs
npm login
npm publish .pack/tracedeck-0.1.0.tgz --access public
```

That first version has no provenance statement; all versions published by the workflow do.

After the first publish, in the package's **Settings** on npmjs.com, choose **Require two-factor authentication and disallow tokens** under publishing access, so only the workflow can publish.

### 3. Publish 0.1.0 through the workflow

```sh
git switch main && git pull
git tag v0.1.0
git push origin v0.1.0
```

Then watch **Actions → Release**. GitHub creates the `npm` environment on the first run. To be asked before every publish, add yourself under **Settings → Environments → npm → Required reviewers**.

### 4. Check the result

- `npm view tracedeck` shows version 0.1.0.
- The package page on npmjs.com shows a **Provenance** badge that links to the workflow run (not for a version published by hand).
- `npx tracedeck --version` prints `0.1.0`.
- In the README, remove the comment marks around the npm badge.

## Turn on the demo site

The [Demo site workflow](../.github/workflows/pages.yml) builds the demo from made-up data on every push to `main` and puts it on the `gh-pages` branch.

1. After the first merge to `main`, wait for **Actions → Demo site** to finish. It creates the `gh-pages` branch.
2. Go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`, and save.
3. After a minute the demo is at <https://taha-aamir-sheikh.github.io/tracedeck/>.

## Later releases

1. Raise the version in `packages/cli/package.json` (the one source of the version) and add a section to `CHANGELOG.md`.
2. Merge that change to `main`.
3. Tag it as above with the new version.
