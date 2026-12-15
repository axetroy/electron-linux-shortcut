# AGENTS.md

本文件是给 AI Agent 与贡献者的仓库工作指南。修改代码前请先读完，尤其是「变更集」一节。完整设计依据见 `DESIGN.md`。

## 项目速览

- **用途**：为 Electron 应用在 Linux 上创建/卸载 `.desktop` 桌面快捷方式。
- **运行时**：Node.js >= 16，零运行时依赖（只有 `devDependencies`）。
- **源码**：TypeScript ESM，位于 `src/*.ts`；发布产物是编译后的 `dist/`，含 `.d.ts` 与 source map。
- **包管理**：pnpm，版本由 `package.json` 的 `packageManager` 固定。pnpm 12 与 TypeScript 7 要求更高的 Node 版本，所以开发/CI 用 18+；运行时最低支持 Node 16，由本地 `pnpm run compat` 验证，CI 不再覆盖 Node 16。
- **发布工具**：`@changesets/cli` v3 要求 Node >= 22.11；发布工作流使用 Node 24。
- **依赖更新**：不使用 Dependabot，依赖与 GitHub Actions 版本由维护者手工升级。

## 强制流程：变更集（Changeset）

**任何会改变对外行为的源码改动，必须在同一个 PR 中新增一个 changeset 文件。** 发布完全由 `.changeset/*.md` 驱动：没有 changeset，就不会生成版本 PR，也不会发布到 npm。

操作规则：

1. 运行 `pnpm changeset`，按实际影响选择级别：
   - `patch`：bug 修复、不改变 API 的小修。
   - `minor`：新增向后兼容的能力或选项。
   - `major`：破坏性变更（删除/重命名/改变选项语义、改变返回结构、改变模块格式等）。
2. 变更说明要面向使用者，写清楚「用户会看到什么变化」，不要只写内部实现（如"重构了 XXX"）。
3. 仅测试、构建工具、CI、文档或仓库配置改动：运行 `pnpm changeset --empty`，明确表示本次不发布。
4. 多个不相关的改动请拆成多个 changeset，不要把不同目的混在一条里。
5. **不要**手动改 `CHANGELOG.md` 或 `package.json` 的 `version` 来模拟发布。版本与 CHANGELOG 由 `pnpm run version-packages` 自动生成。
6. 提交前用 `pnpm changeset status` 确认待发布内容符合预期。

发布链路：push 到 `main` → `release.yml` 检测 changeset → 有则创建/更新 `chore(release): version packages` PR → 合并该 PR 后自动执行 `pnpm run release`。npm 使用 Trusted Publishing（OIDC），仓库里没有 `NPM_TOKEN`，provenance 自动生成；npmjs.com 上绑定的 workflow 文件名必须是 `release.yml`。

## 仓库结构

| 路径 | 职责 |
| --- | --- |
| `src/index.ts` | 公共 API 与编排：`createShortcut` / `removeShortcut` / `listShortcuts`，导出四个类型/接口 |
| `src/desktop-entry.ts` | `.desktop` 文本生成、`Exec` 转义、`Name` 清洗，始终写入 `X-Electron-Shortcut=1` |
| `src/paths.ts` | `xdg-user-dir DESKTOP` 探测、`~/Desktop` 回退、`which` 解析裸命令 |
| `src/icon.ts` | 默认图标三级查找、显式图标存在性校验 |
| `src/registry.ts` | 文件写入/权限/删除、数据库刷新、`isOwnedFile`、`listOwnedFiles` |
| `src/electron.ts` | 用 `createRequire` 懒加载 Electron（CJS 包），仅在 Electron 运行时可用 |
| `test/shortcut.test.js` | 行为测试（`node:test`），从 `dist/index.js` 导入 |
| `test/types.test.ts` | 通过包名自引用校验发布的 `exports.types` |
| `test/compat.mjs` | Node 16 运行时冒烟检查，不依赖 `node:test` 的 mock API |
| `.changeset/` | 发布变更记录；发布流程的唯一输入 |
| `README.md` / `README.en.md` | 中英文文档，必须同步更新 |

## 开发命令

```bash
pnpm install              # 按 pnpm-lock.yaml 安装
pnpm run build            # tsc -> dist/
pnpm run typecheck        # 只检查类型，不产出
pnpm test                 # 先构建，再跑 node:test
pnpm run check            # 构建 + 类型检查 + 全部测试
pnpm run coverage         # c8 覆盖率报告（文本 + coverage/lcov.info）
pnpm run coverage:check   # 覆盖率门禁：行 80% / 分支 60% / 函数 90%
pnpm run compat           # 最低运行时（Node 16）冒烟检查
pnpm changeset            # 新增变更记录（见上节）
pnpm changeset status     # 预览待发布内容
pnpm run version-packages # 消费 changeset，升版本并更新 CHANGELOG
pnpm pack --dry-run       # 检查发布内容
```

CI：Node 18 / 20 / 22 / 24 跑构建、类型检查、测试与打包检查；Node 16 不在 CI 覆盖范围内，只在本地用 `pnpm run compat`（`test/compat.mjs`）做运行时冒烟验证。

## 编码约定

- **API 最小化**：对外只保留三个函数；通过选项覆盖默认值，不要求调用方理解 `.desktop` 规范。
- **结果可诊断**：所有函数返回 `Promise<ShortcutResult>`（`{ ok, files, warnings, errors }`）。`errors` 非空时 `ok` 必须为 `false`；`warnings` 不阻断。业务失败不要抛异常，内部异常捕获后转成 `errors` 条目。
- **归属单一实现点**：所有归属判断必须调用 `src/registry.ts` 的 `isOwnedFile`，不要散落 `includes("X-Electron-Shortcut=1")` 之类的判断。覆写保护、删除、`listShortcuts` 都走它。
- **文件生成**：字段与转义规则只在 `src/desktop-entry.ts` 实现，遵循 freedesktop Desktop Entry 规范；`Exec` 不得含换行，`Name` 中的 `/` 换成 `-`。`StartupWMClass` 仅在使用默认命令时写入。
- **路径与权限**：只写 `~/Desktop` 与 `~/.local/share/applications`；桌面文件 `0755`；应用目录写完后尝试 `update-desktop-database`；数据库刷新失败只记 warning。
- **不越界**（设计中的非目标）：不碰系统目录 `/usr/share/applications`，不执行 `sudo`/提权，不检测或修复 `chrome-sandbox`，不探测真实 `StartupWMClass`，不提供 CLI，不管理图标主题目录，不支持 Windows/macOS。

## 修改源码时的清单

1. 先确认是否需要 changeset（见上节），大多数用户可见改动都需要。
2. 修改对应职责的模块，不要把逻辑塞进 `index.ts`。
3. 在 `test/shortcut.test.js` 补充用例；测试要用临时目录并覆盖 `HOME`，mock 子进程命令与 Electron，不污染真实用户目录。
4. 若涉及最低运行时兼容性，更新 `test/compat.mjs`。
5. 行为或用法变化时，**同时更新 `README.md` 与 `README.en.md`**；CHANGELOG 由 changeset 生成，不要手改。
6. 运行 `pnpm run check`、`pnpm run compat`，必要时 `pnpm pack --dry-run`。
7. 提交信息遵循 Conventional Commits（如 `feat: ...`、`fix: ...`、`docs: ...`、`ci: ...`）；破坏性变更用 `!` 或 `BREAKING CHANGE:` 标注。
