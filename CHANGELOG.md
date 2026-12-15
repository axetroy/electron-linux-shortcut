# Changelog

## 1.0.0

### Major Changes

- 3b8dc5f: Initial 1.0.0 release.
  
  - Add `createShortcut(options?)`, `removeShortcut({ name | file })` and
    `listShortcuts()` for managing Linux `.desktop` shortcuts.
  - Enforce ownership through `X-Electron-Shortcut=1`: overwrites and deletions
    only apply to files created by this package.
  - Generate freedesktop-compliant `Exec` values and sanitize shortcut names.
  - Ship TypeScript ESM output with generated declarations; `require()` is no
    longer supported, use `import` instead.
  - Require Node.js 16 or newer at runtime, with no runtime dependencies.

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **BREAKING**: 源码迁移到 TypeScript，发布产物改为 ESM-only；`require()` 不再可用，请使用 `import`。
- 构建产物统一放到 `dist/`，类型声明由 `tsc` 自动生成。
- 发布流程迁移到 Changesets + GitHub Actions（npm Trusted Publishing / OIDC）。
- 最低运行时版本从 Node.js 18 降到 16（运行时兼容，构建工具链要求更高）。
