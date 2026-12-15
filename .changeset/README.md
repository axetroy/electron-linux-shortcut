# Changesets

这个目录由 [Changesets](https://github.com/changesets/changesets) 管理。

## 添加变更记录

每次包含用户可见变更的 PR 都应带一个 changeset：

```bash
pnpm changeset
```

选择变更级别（`patch` / `minor` / `major`）并填写说明。仅改测试、构建工具等不需要发布时，用 `pnpm changeset --empty`。

## 发布流程

1. changeset 文件随 PR 合并到 `main`。
2. GitHub Actions 中的 `release.yml` 会自动创建/更新「Version Packages」PR：提升 `package.json` 版本、更新 `CHANGELOG.md`、删除已消费的 changeset。
3. 该 PR 合并后，同一工作流通过 npm Trusted Publishing（OIDC）执行 `pnpm run release` 发布，自动生成 provenance。

本地可用以下命令预览：

```bash
pnpm changeset status
pnpm run version-packages
```
