# electron-linux-shortcut

[简体中文](./README.md) | English

[![CI](https://github.com/axetroy/electron-linux-shortcut/actions/workflows/ci.yml/badge.svg)](https://github.com/axetroy/electron-linux-shortcut/actions/workflows/ci.yml)

A zero-runtime-dependency Node.js package for creating and removing Linux desktop shortcuts (`.desktop` files) from Electron apps. You only need to decide three things: what the shortcut is called, what command it runs, and which icon it uses. Everything else (desktop directory probing, `Exec` escaping, permissions, database refresh) is handled internally.

## Installation

```bash
npm install electron-linux-shortcut
```

Requires Node.js >= 16. **This package is ESM-only** (written in TypeScript, compiled to ESM with type declarations on publish) and has no runtime dependencies.

## Usage

```js
import { createShortcut, removeShortcut, listShortcuts } from "electron-linux-shortcut";

// Create a shortcut for the current app (uses app.getName(), app.getPath("exe")
// and an auto-detected icon)
await createShortcut();

// Open a directory (explicit command and arguments)
await createShortcut({
  name: "Project Docs",
  command: "/usr/bin/xdg-open",
  args: ["/home/user/Documents"],
  icon: "/home/user/Pictures/folder.png",
});

// Launch the current app with arguments
await createShortcut({
  name: "MyApp (Debug)",
  args: ["--inspect=9229"],
});

// List shortcuts created by this package
const files = await listShortcuts();

// Remove a shortcut
await removeShortcut({ name: "Project Docs" });
// or remove it by absolute file path
await removeShortcut({ file: "/home/user/Desktop/Project Docs.desktop" });
```

All APIs return a `Promise` and express business outcomes as structured results rather than exceptions:

```js
const { ok, files, warnings, errors } = await createShortcut();
if (!ok) {
  console.error(errors);
}
```

A non-empty `warnings` array does not affect `ok`; `ok` is `false` only when `errors` is non-empty.

### `createShortcut(options?)`

| Option | Default | Description |
| --- | --- | --- |
| `name` | `app.getName()` | Display name, also used as the file name (spaces preserved, `/` replaced with `-`) |
| `command` | `app.getPath("exe")` | Absolute paths are used directly; bare command names are resolved with `which` |
| `args` | `[]` | Command arguments, escaped per the freedesktop specification |
| `icon` | auto-detected | A missing icon is recorded in `warnings` and the `Icon` field is omitted |
| `target` | `"desktop"` | `"desktop"` / `"applications"` / `"both"` |
| `overwrite` | `true` | Whether to overwrite an existing target (only files created by this package) |

Default icon lookup order: `process.resourcesPath/icon.png`, `app.getAppPath()/build/icon.png`, `app.getAppPath()/icon.png`.

The desktop directory is probed with `xdg-user-dir DESKTOP`, falling back to `~/Desktop`; the applications directory is `~/.local/share/applications`. Desktop files are created with mode `0755`; after writing to the applications directory, `update-desktop-database` is attempted.

### `removeShortcut(options)`

Either `name` or `file` is required (when both are given, `file` takes precedence). With `name`, the desktop and applications directories are searched for a matching `<name>.desktop`. A missing file is not an error: the call returns `ok: true` with a note in `warnings` (idempotent removal).

### `listShortcuts()`

Returns the paths of all `.desktop` files created by this package in the desktop and applications directories.

## Ownership marker

Every `.desktop` file created by this package contains a line `X-Electron-Shortcut=1`. It is the **only** basis for overwrite protection, deletion, and `listShortcuts()`:

- `createShortcut` refuses to overwrite an existing same-named file without the marker, even with `overwrite: true`.
- `removeShortcut` refuses to delete a file without the marker (returns `ok: false`, file left untouched).
- `listShortcuts` returns only files that contain the marker.

As a result, hand-written or system-provided shortcuts are never removed by mistake.

## Non-goals

- Do not detect or fix `chrome-sandbox` permissions.
- Do not probe `StartupWMClass` (only filled with the name in the default case).
- No CLI.
- Do not handle system-wide directories (`/usr/share/applications`).
- Never run `sudo` or any privilege escalation.
- Do not manage icon theme directories (no copying icons into `hicolor`).
- No Windows or macOS support.

## Development & verification

```bash
pnpm install         # install from pnpm-lock.yaml
pnpm run build       # compile TypeScript into dist/ (.js / .d.ts / source maps)
pnpm run typecheck   # type-check without emitting files
pnpm test            # build, then run behavior tests with node:test
pnpm run check       # type-check + build + all tests
pnpm run coverage    # c8 coverage report (terminal + coverage/lcov.info)
pnpm run coverage:check # coverage gate (lines 80% / branches 70% / functions 90%)
pnpm pack --dry-run  # inspect the actual publish contents (dist/ only)
```

The source lives in `src/*.ts` with `src/index.ts` as the public entry point; `exports` points to `dist/index.js` and `dist/index.d.ts`. This repository uses pnpm (version pinned by `packageManager` in `package.json`, optionally via Corepack). Tests use Node.js's built-in `node:test`; TypeScript and `@types/node` are `devDependencies` only, so the **runtime remains dependency-free**.

CI runs the checks on Node.js 18 / 20 / 22 / 24, including the coverage gate. Coverage is produced by `c8` and mapped back to `src/*.ts` (c8 is pinned to 10.x for Node 18 compatibility; it is a `devDependency` only, so the runtime stays dependency-free). The minimum supported runtime is Node.js 16 (the build toolchain requires a newer version); run `pnpm run compat` locally for a runtime smoke check.

## Releasing

Releases are automated with [Changesets](https://github.com/changesets/changesets) + GitHub Actions, using npm **Trusted Publishing** (tokenless OIDC) with automatically generated provenance.

**One-time setup:**

1. On npmjs.com, open the package → Settings → Trusted publishing → GitHub Actions and enter:
   - Owner: `axetroy`
   - Repository: `electron-linux-shortcut`
   - Workflow filename: `release.yml`
2. In the GitHub repository, go to Settings → Actions → General: enable *Allow GitHub Actions to create and approve pull requests* and set Workflow permissions to *Read and write*.

**Normal releases:**

1. Add a changeset in any PR with user-visible changes by running `pnpm changeset` (use `pnpm changeset --empty` for test/tooling-only changes).
2. After merging to `main`, `release.yml` automatically creates/updates a `chore: release` PR: bumping the version, updating `CHANGELOG.md`, and consuming the changeset files.
3. Once that PR is merged, the workflow runs `pnpm run release` to publish. No `NPM_TOKEN` and no manual tagging are required.

You can preview locally with `pnpm changeset status` and `pnpm run version-packages`.

## License

MIT
