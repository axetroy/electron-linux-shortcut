# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **BREAKING**: 源码迁移到 TypeScript，发布产物改为 ESM-only；`require()` 不再可用，请使用 `import`。
- 构建产物统一放到 `dist/`，类型声明由 `tsc` 自动生成。
- 发布流程迁移到 Changesets + GitHub Actions（npm Trusted Publishing / OIDC）。
- 最低运行时版本从 Node.js 18 降到 16（CI 增加独立的 Node 16 冒烟检查）。

## [1.0.0] - 2026-12-15

### Added

- `createShortcut(options?)` — create a `.desktop` shortcut on the desktop,
  in `~/.local/share/applications`, or both.
- `removeShortcut({ name | file })` — remove shortcuts created by this package.
- `listShortcuts()` — list owned `.desktop` files in both user directories.
- Strict ownership model: every generated file carries `X-Electron-Shortcut=1`;
  overwriting, deleting and listing all rely on that marker only.
- freedesktop-compliant `Exec` escaping and `Name` sanitization.
- TypeScript declarations (`index.d.ts`) and zero runtime dependencies.
