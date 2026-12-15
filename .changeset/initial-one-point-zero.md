---
"electron-linux-shortcut": major
---

Initial 1.0.0 release.

- Add `createShortcut(options?)`, `removeShortcut({ name | file })` and
  `listShortcuts()` for managing Linux `.desktop` shortcuts.
- Enforce ownership through `X-Electron-Shortcut=1`: overwrites and deletions
  only apply to files created by this package.
- Generate freedesktop-compliant `Exec` values and sanitize shortcut names.
- Ship TypeScript ESM output with generated declarations; `require()` is no
  longer supported, use `import` instead.
- Require Node.js 16 or newer at runtime, with no runtime dependencies.
