# Workflow — edit, tag, pin

The npm counterpart of `/var/www/openshelf/knowledge/vendor-workflow.md`.

## Editing

1. Edit in `/var/www/vendor/mobile-kit` (this checkout). Do not edit a copy inside a consuming
   app's `node_modules`.
2. `npm test` and `npm run typecheck` at the root.
3. Bump the changed package's `version` in its `package.json` (semver).
4. Commit, then tag per package: `git tag reader-v0.3.0` (pattern `<pkg>-v<semver>`).
5. Publish: `npm publish --workspace @libraryofages/<pkg>` to public npm (organisation
   `libraryofages`, MIT, `publishConfig.access: public`), after `npm login` as an org member.
   kit-core first, since the other three depend on it. No token or `.npmrc` is involved.
   Until then, `scripts/pack.sh [out-dir]` (on a clean tree, from `main`) packs all four packages
   into tarballs an app vendors by path; each tarball's `package.json` carries `"kitCommit"`, the
   trunk sha it came from.
6. Pin the new version in the consuming app's `package.json` and `npm install` there. A rebuilt
   tarball with an unchanged version is served from npm's cache under the lockfile's old
   `integrity`: drop that entry (or bump the version) and check `kitCommit` in `node_modules`.

## Local development against an app

Point the app's Metro at this checkout instead of a published version: add the kit root to
`watchFolders` and `nodeModulesPaths` in the app's `metro.config.js` (see
`apps/playground/metro.config.js`), and map `@libraryofages/*` to `packages/*/src/index.ts` in
the app's `tsconfig.json` `paths`. Never commit a symlink into the app.

## Playground first

Every package feature is built and driven in `apps/playground` on fixtures before an app adapter
is written. The playground's Maestro/Playwright flows are the package-level acceptance.

## Browser-to-Expo handoff for a vertical

Use the same CTE Expo host and the existing shared packages. The vertical
supplies its identity, theme, artwork, content API, and feature configuration.
The API supplies authored sections, grouped works, editions, reading units,
and access. Canon order and Summa structure come from the API.

Validate the config and export both browser builds before designing native
changes. The Metro cache key includes each vertical's manifest inputs, so a
build cannot reuse the other brand's compiled Expo manifest.

```sh
npm run typecheck --workspace @libraryofages/shell
APP_VERTICAL=ethiopiancanon EXPO_PUBLIC_CTE_API_BASE=http://127.0.0.1:18152 \
  EXPO_PUBLIC_CTE_SHARED_WEB_READER=1 npm run export:web --workspace cte -- --output-dir /tmp/cte-canon-review
APP_VERTICAL=aquinas EXPO_PUBLIC_CTE_API_BASE=http://127.0.0.1:18156 \
  EXPO_PUBLIC_CTE_SHARED_WEB_READER=1 npm run export:web --workspace cte -- --output-dir /tmp/cte-aquinas-review
```

The browser review uses the LOA web reader and player mounted by the content
host. The next native pass must use the shared kit reader and player and verify
the same interactions on a device. Carry forward the canon listening plans,
daily and lesson document references, app-scoped cloud progress, note access,
and follow behavior. Check each route against the browser review before building
a device release. The Aquinas artwork in the staging config uses the existing
temporary app assets.

### Device verification checklist

- Use the `apps/cte/verticals/ethiopiancanon` and `apps/cte/verticals/aquinas`
  configurations from this worktree. The host resolves `@libraryofages/kit-core`,
  `reader`, `player`, `shell`, `auth`, and `downloads` as npm workspaces.
  Versions are in each package.json (kit main: kit-core 0.1.4). Pin the tested commit or build all the packages
  from the same revision if vendoring them into another consumer.
- Start the selected vertical via `APP_VERTICAL=<key> EXPO_PUBLIC_CTE_API_BASE=<reachable-stage-url> npm run start --workspace cte`.
  Use the isolated API for that vertical. A physical phone needs a reachable
  staging origin. Browser loopback addresses are specific to this workstation.
- Open both CTE apps on their native editorial Home. Exercise Read Genesis,
  Browse the canon, the Summa and both introductory courses from their actual
  routes. A cold-start deep link must still open its intended destination.
- On Aquinas Home, verify Daily Devotional immediately above Daily Learning
  using the staged pair for the device date. Open each title separately. Exercise
  the legacy devotional-only response, the Learning guest preview and a full
  entitled item. Confirm Back, an incoming link and returning after sign-in keep
  the correct daily part. Review phone and tablet screenshots from the actual
  native packages and record their build provenance.
- Open an Ethiopian canonical book with two volumes and a Summa article from
  their real navigation. Check the persisted routes and the read/play controls on
  a phone and a tablet. Reuse the existing kit reader and player for canonical
  books, summaries, article units, daily readings and lessons.
- Compare against the browser screenshots and test the note phrase, icon,
  and audio. Check timed narration, page turns, returning to narration, and
  playback visibility. Verify lock-screen controls and release playback when
  the app closes. Check the three canon listening modes in the single shared
  player.
- Use one stage CTE account on two devices to read and listen. Verify each
  vertical restores its own position and applies its own entitlement. Verify
  the separate LOA account and its sign-out behavior. Exercise offline data
  and purchase restore through the existing kit with isolated fixtures.

The later browser refinement uses queue progress in addition to per-title
listening records. Carry both through the same app-scoped cloud store.
On device, compare the compact sticky controls, inline Read along and
purposeful Back behavior, retained browse positions, and the automatic
offer at a preview cutoff. Wire the existing store purchase and restore
steps to the same offer only after verified store configuration.

## Private Android candidates

Use a clean checkout and the intended vertical. Set CTE_PRIVATE_ANDROID_CODE to a value
higher than the current main-package candidate and installed version. Run Expo prebuild
for Android with --no-install in apps/cte and assembleRelease using the existing private
test signer. Check the package, version, embedded bundle and certificate with aapt,
unzip and apksigner. Never use the private debug signer for store delivery. Play app
signing and the upload certificate are separate evidence.

On a dedicated device, record the installed package, signer, version, saved places and
entitlement before adb install -r. Test the resulting data and restore, then record
the SHA-256 of the tested file. Keep preview and incompatible Play installations
intact. Use the existing account to sync before any separately authorized migration.

Run scripts/private_apk.py with Python 3.11+, the tested file and --tested-sha256.
Review the dry run, then repeat with --apply. This holds a shared lock, checks each
APK by signed package, stages outside the install folder and moves older candidates
to a separate archive. Confirm the owner-only Drive metadata, download and hash,
and repeat the in-place test with the download before reporting an upgrade. A local
mount check alone cannot prove cloud delivery or signing compatibility with Play.

### CTE platform parity before packaging

Run `npm run parity` at the repository root after installing dependencies, before
Expo prebuild, EAS Build or a local Android/iOS package. Run it again on the
exact candidate for web publication. This checkout has EAS profiles and a
private APK rotation utility, with no shared phone packaging gate. The command
belongs in the external build preflight. It intentionally exits nonzero while
the Home and navigation differences remain open.

The Jest Expo harness renders both shipped vertical configurations through
ShellApp with web, iOS and Android host settings. It inspects the rendered
test IDs, accessibility roles and labels for signed-out and signed-in Account,
Home, the opened side menu, reader chrome, playback, reader settings and the
unlock offer. Counts are in web, iOS, Android order. A difference line names
the app, surface, platforms where the feature appeared and the rendered marker.
A marker can represent structure or copy. Several markers can describe one
feature. Review the actual screens before deciding how to resolve it.

Only exact entries with a phone-specific reason in
`packages/shell/src/__tests__/phone-differences.json` may differ. Review changes
to that file with the platform change. Unlisted and stale entries fail.
Fixtures replace the network, SDKs, page host, clock day and audio engine.
The web provider wrappers render with stub SDKs. This check cannot verify
browser layout, an SDK iframe, an installed binary or a real transaction.
Keep the device and browser checks above.
