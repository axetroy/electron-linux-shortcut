# electron-linux-shortcut

简体中文 | [English](./README.en.md)

[![CI](https://github.com/axetroy/electron-linux-shortcut/actions/workflows/ci.yml/badge.svg)](https://github.com/axetroy/electron-linux-shortcut/actions/workflows/ci.yml)

零依赖的 Node.js 包，供 Electron 应用在 Linux 上创建和卸载桌面快捷方式（`.desktop` 文件）。只需关心快捷方式叫什么、执行什么命令、用什么图标，其余细节（桌面目录探测、`Exec` 转义、权限设置、数据库刷新）由包内处理。

## 安装

```bash
npm install electron-linux-shortcut
```

要求 Node.js >= 16。**本包为 ESM-only**（TypeScript 编写，发布时编译为 ESM 并附带类型声明），没有运行时依赖。

## 使用

```js
import { createShortcut, removeShortcut, listShortcuts } from "electron-linux-shortcut";

// 为当前应用创建桌面快捷方式（使用 app.getName() / app.getPath("exe") / 自动查找图标）
await createShortcut();

// 打开某个目录（显式指定命令与参数）
await createShortcut({
  name: "项目文档",
  command: "/usr/bin/xdg-open",
  args: ["/home/user/Documents"],
  icon: "/home/user/Pictures/folder.png",
});

// 带参数启动当前应用
await createShortcut({
  name: "MyApp (调试)",
  args: ["--inspect=9229"],
});

// 列出本包创建的快捷方式
const files = await listShortcuts();

// 卸载
await removeShortcut({ name: "项目文档" });
// 或按文件路径卸载
await removeShortcut({ file: "/home/user/Desktop/项目文档.desktop" });
```

所有 API 都返回 `Promise`，并且以结构化结果表达业务结果，不靠抛异常：

```js
const { ok, files, warnings, errors } = await createShortcut();
if (!ok) {
  console.error(errors);
}
```

`warnings` 非空不会影响 `ok`；只有 `errors` 非空时 `ok` 才为 `false`。

### `createShortcut(options?)`

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `name` | `app.getName()` | 显示名称，同时作为文件名（空格保留，`/` 替换为 `-`） |
| `command` | `app.getPath("exe")` | 绝对路径直接使用；裸命令名用 `which` 解析 |
| `args` | `[]` | 命令参数，按 freedesktop 规范转义 |
| `icon` | 自动查找 | 不存在时记入 `warnings` 并省略 `Icon` 字段 |
| `target` | `"desktop"` | `"desktop"` / `"applications"` / `"both"` |
| `overwrite` | `true` | 目标已存在时是否覆盖（仅覆盖本包创建的文件） |

默认图标查找顺序：`process.resourcesPath/icon.png`、`app.getAppPath()/build/icon.png`、`app.getAppPath()/icon.png`。

桌面目录通过 `xdg-user-dir DESKTOP` 探测，失败时回退 `~/Desktop`；应用目录为 `~/.local/share/applications`。桌面目录下的文件权限为 `0755`；写入应用目录后会尝试执行 `update-desktop-database`。

### `removeShortcut(options)`

必须传 `name` 或 `file` 之一（同时传入时 `file` 优先）。按 `name` 时会在桌面目录与应用目录下搜索同名 `.desktop` 文件。文件不存在时返回 `ok: true` 并在 `warnings` 中说明（幂等卸载）。

### `listShortcuts()`

返回桌面目录和应用目录下所有由本包创建的 `.desktop` 文件路径。

## 归属标记

本包创建的所有 `.desktop` 文件都带有一行 `X-Electron-Shortcut=1`。这是创建时的覆写保护、删除操作以及 `listShortcuts()` 判断归属的**唯一依据**：

- `createShortcut` 即使 `overwrite: true`，也拒绝覆写不含该标记的同名文件。
- `removeShortcut` 拒绝删除不含该标记的文件（返回 `ok: false`，文件保持不变）。
- `listShortcuts` 只返回含该标记的文件。

因此本包不会误删用户手写或系统自带的快捷方式。

## 非目标

- 不检测或修复 `chrome-sandbox` 权限。
- 不探测 `StartupWMClass`（仅默认场景用名称填充）。
- 不提供 CLI。
- 不处理系统级目录（`/usr/share/applications`）。
- 不执行 `sudo` 或任何提权操作。
- 不管理图标主题目录（不复制图标到 `hicolor`）。
- 不支持 Windows 和 macOS。

## 开发与验证

```bash
pnpm install        # 按 pnpm-lock.yaml 安装
pnpm run build      # TypeScript 编译到 dist/（生成 .js / .d.ts / source map）
pnpm run typecheck  # 类型检查（不产出文件）
pnpm test           # 先构建，再用 node:test 跑行为测试
pnpm run check      # 类型检查 + 构建 + 全部测试
pnpm run coverage   # c8 覆盖率报告（终端 + coverage/lcov.info）
pnpm run coverage:check # 覆盖率门禁（行 80% / 分支 70% / 函数 90%）
pnpm pack --dry-run # 检查实际发布内容（仅含 dist/）
```

源码位于 `src/*.ts`，对外入口为 `src/index.ts`；`exports` 指向 `dist/index.js` 与 `dist/index.d.ts`。本仓库使用 pnpm（版本由 `package.json` 的 `packageManager` 固定，可通过 Corepack 启用）。测试使用 Node.js 内置 `node:test`，TypeScript 与 `@types/node` 仅作为 `devDependencies`，**运行时依然零依赖**。

CI 会在 Node.js 18 / 20 / 22 / 24 上执行上述检查，包括覆盖率门禁。覆盖率由 `c8` 生成并映射回 `src/*.ts`（c8 固定在 10.x 以兼容 Node 18，仅作 `devDependencies`，运行时依然零依赖）。运行时最低支持 Node.js 16（构建工具链要求更高版本）；本地可用 `pnpm run compat` 执行运行时冒烟检查。

## 发布

发布由 [Changesets](https://github.com/changesets/changesets) + GitHub Actions 自动完成，使用 npm **Trusted Publishing（OIDC 免令牌）**，provenance 自动生成。

**首次配置：**

1. npmjs.com → 包 → Settings → Trusted publishing → GitHub Actions，填写：
   - Owner：`axetroy`
   - Repository：`electron-linux-shortcut`
   - Workflow filename：`release.yml`
2. GitHub 仓库 Settings → Actions → General：勾选 *Allow GitHub Actions to create and approve pull requests*，Workflow permissions 设为 *Read and write*。

**日常发布：**

1. 包含用户可见变更的 PR 中运行 `pnpm changeset` 添加变更记录（仅测试/工具改动可用 `pnpm changeset --empty`）。
2. 合并到 `main` 后，`release.yml` 自动创建/更新 `chore: release` PR：提升版本、更新 `CHANGELOG.md`、消费 changeset 文件。
3. 合并该 PR 后，工作流执行 `pnpm run release` 发布。不需要 `NPM_TOKEN`，也不需要手动打 tag。

本地预览可用 `pnpm changeset status` 与 `pnpm run version-packages`。

## 许可证

MIT
