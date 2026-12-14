# electron-linux-shortcut 白皮书

## 1. 概述

`electron-linux-shortcut` 是一个零依赖的 Node.js 包，供 Electron 应用在 Linux 上创建和卸载桌面快捷方式（`.desktop` 文件）。它解决的核心问题是：Electron 应用（尤其是 AppImage、免安装目录、开发态）在 Linux 桌面环境里缺少启动器入口，而手写 `.desktop` 文件容易在 `Exec` 路径、图标路径、可执行权限上出错。

包的目标是让调用方只需关心三件事：**快捷方式叫什么、执行什么命令、用什么图标**。其余细节（桌面目录探测、`Exec` 转义、权限设置、数据库刷新）由包内部处理。

## 2. 设计原则

1. **API 最小化**：只暴露创建和卸载两个核心函数，不要求调用方理解 `.desktop` 规范。
2. **默认值可用**：无参数调用即可为当前 Electron 应用创建桌面快捷方式。
3. **覆盖优先**：任何默认值都可以通过选项覆盖，支持“打开目录”“带参数启动”等场景。
4. **结果可诊断**：所有函数返回结构化结果对象，不靠抛异常表达业务失败。
5. **零运行时依赖**：只用 Node.js 内置模块（`fs`、`path`、`child_process`、`os`）。
6. **不碰系统目录**：只写用户目录（`~/Desktop`、`~/.local/share/applications`），不执行 `sudo`。

## 3. 包结构

```
electron-linux-shortcut/
├── package.json
├── index.js              # 入口，导出 createShortcut / removeShortcut / listShortcuts
├── index.d.ts            # TypeScript 类型声明
├── src/
│   ├── desktop-entry.js  # .desktop 内容生成与 Exec 转义
│   ├── paths.js          # 桌面目录探测、应用目录解析
│   ├── icon.js           # 默认图标查找
│   └── registry.js       # 文件写入、权限、数据库刷新
└── test/
    └── *.test.js
```

`package.json` 要求：`"type": "commonjs"`（或 ESM 双出口，实现时二选一，推荐 CommonJS 兼容性更好），`"engines": { "node": ">=18" }`，无 `dependencies`。

## 4. 公共 API

### 4.1 类型定义

```ts
export interface ShortcutOptions {
  /** 快捷方式显示名称。默认取 app.getName() */
  name?: string;
  /** 要执行的命令。默认 app.getPath("exe") */
  command?: string;
  /** 命令参数。默认 [] */
  args?: string[];
  /** 图标绝对路径。默认自动查找应用自带图标，找不到则省略 Icon 字段 */
  icon?: string;
  /** 写入位置。默认 "desktop" */
  target?: "desktop" | "applications" | "both";
  /** 目标文件已存在时是否覆盖。默认 true */
  overwrite?: boolean;
}

export interface RemoveOptions {
  /** 按名称查找并删除，会在桌面目录和应用目录下搜索同名 .desktop 文件 */
  name?: string;
  /** 显式指定 .desktop 文件绝对路径，优先级高于 name */
  file?: string;
}

export interface ShortcutResult {
  ok: boolean;
  /** 创建时：写入的文件路径列表；卸载时：删除的文件路径列表 */
  files: string[];
  warnings: string[];
  errors: string[];
}

export function createShortcut(options?: ShortcutOptions): Promise<ShortcutResult>;
export function removeShortcut(options: RemoveOptions): Promise<ShortcutResult>;
export function listShortcuts(): Promise<string[]>;
```

### 4.2 `createShortcut`

**默认行为**：无参数调用时，用 `app.getName()` 作为名称、`app.getPath("exe")` 作为命令、自动查找图标，在桌面目录创建 `.desktop` 文件。

**命令解析规则**：
*   `command` 是绝对路径 → 直接使用。
*   `command` 是裸命令名（如 `xdg-open`）→ 用 `which` 解析为绝对路径；解析失败则返回 `ok: false`，`errors` 中包含 `"command not found: <name>"`。
*   `command` 未传 → 使用 `app.getPath("exe")`；若无法获取（非 Electron 环境），返回 `ok: false`。

**图标解析规则**：按顺序查找 `process.resourcesPath/icon.png`、`app.getAppPath()/build/icon.png`、`app.getAppPath()/icon.png`。传入 `icon` 时校验文件存在，不存在则记入 `warnings` 并省略 `Icon` 字段（不阻断创建）。

**写入位置**：
*   `desktop`：用 `xdg-user-dir DESKTOP` 探测桌面目录；命令不存在或输出为空时回退 `~/Desktop`。
*   `applications`：`~/.local/share/applications`。
*   `both`：两处都写。

**写入后处理**：桌面目录下的文件执行 `chmod 0o755`；应用目录写入后尝试执行 `update-desktop-database ~/.local/share/applications`，命令不存在则静默跳过。

**覆盖策略**：`overwrite: true` 直接覆写；`false` 且目标存在时返回 `ok: false`，`errors` 包含 `"file exists: <path>"`。

### 4.3 `removeShortcut`

*   传 `file` 时直接删除该文件，删除前读取内容确认包含 `Type=Application`，否则拒绝删除并在 `errors` 说明。
*   传 `name` 时，在桌面目录和 `~/.local/share/applications` 下查找 `<name>.desktop`，逐个校验后删除。
*   两者都未传时返回 `ok: false`，`errors` 包含 `"name or file is required"`。
*   删除后若删的是应用目录文件，尝试刷新数据库。
*   文件不存在时不计为错误，记入 `warnings`（幂等卸载）。

### 4.4 `listShortcuts`

返回桌面目录和应用目录下所有由本包创建的 `.desktop` 文件路径。判定依据：文件内容包含自定义标记 `X-Electron-Shortcut=1`。该标记由 `createShortcut` 写入，用于卸载和列表时区分本包创建的文件与用户手写文件。

## 5. `.desktop` 文件生成规范

生成内容只包含必要字段，格式如下：

```ini
[Desktop Entry]
Type=Application
Name=<name>
Exec=<escaped command and args>
Icon=<icon path>          # 仅当图标存在时输出
Terminal=false
StartupWMClass=<name>     # 仅当使用默认命令（当前应用）时输出
X-Electron-Shortcut=1
```

**`Exec` 转义规则**（遵循 freedesktop Desktop Entry Specification）：
*   含空格或特殊字符的路径用双引号包裹。
*   参数中的 `"`、`` ` ``、`$`、`\` 前加反斜杠转义。
*   参数之间用单个空格分隔。
*   最终 `Exec` 值中不得含换行。

**`Name` 校验**：非空，不含换行；含 `/` 时替换为 `-`（文件名安全）。文件名取 `<name>.desktop`，名称中的空格保留，路径分隔符替换。

**`StartupWMClass`**：仅当 `command` 未显式传入（即使用当前应用可执行文件）时写入，值取 `name`。显式指定 `command` 时不写该字段。

## 6. 内部模块职责

| 模块 | 职责 |
|---|---|
| `src/desktop-entry.js` | 接收规范化后的字段，输出 `.desktop` 文本；实现 `Exec` 转义和字段校验 |
| `src/paths.js` | `getDesktopDir()` 探测桌面目录；`getApplicationsDir()` 返回应用目录；`resolveCommand(cmd)` 用 `which` 解析裸命令 |
| `src/icon.js` | `findDefaultIcon()` 按优先级查找图标；`validateIcon(path)` 校验存在性 |
| `src/registry.js` | `writeFile(path, content, mode)`、`removeFile(path)`、`refreshDatabase()`、`listOwnedFiles()` |

`index.js` 负责编排：解析选项 → 解析命令和图标 → 生成内容 → 写文件 → 返回结果。所有内部函数同步或异步均可，对外 API 一律返回 Promise。

## 7. 错误与警告语义

*   **`errors` 非空时 `ok` 必须为 `false`**。`errors` 为空时 `ok` 为 `true`，即使 `warnings` 非空。
*   **警告不阻断流程**：图标不存在、数据库刷新命令缺失、卸载时文件不存在，都只记 `warnings`。
*   **错误阻断当前操作**：命令解析失败、目标文件已存在且 `overwrite: false`、`removeShortcut` 未传参数、待删文件不是 `Type=Application`。
*   不抛出未捕获异常；内部异常捕获后转为 `errors` 条目，消息包含原始错误信息。

## 8. 测试要求

实现需覆盖以下用例：

1. 无参数调用 `createShortcut`，在 mock 的 Electron 环境下生成含正确 `Exec` 和 `Name` 的文件。
2. 指定 `command: "/usr/bin/xdg-open"`、`args: ["/tmp"]`，验证 `Exec` 为 `/usr/bin/xdg-open /tmp`。
3. 参数含空格和引号，验证转义结果符合规范。
4. 裸命令 `xdg-open` 能解析为绝对路径；不存在的命令返回 `ok: false`。
5. `overwrite: false` 且文件存在时返回失败。
6. `target: "both"` 时两处都写入，`files` 长度为 2。
7. `removeShortcut({ name })` 删除对应文件；文件不存在时 `ok: true` 且 `warnings` 非空。
8. `removeShortcut` 对非 `Type=Application` 文件拒绝删除。
9. `listShortcuts` 只返回含 `X-Electron-Shortcut=1` 的文件。
10. 桌面目录探测：mock `xdg-user-dir` 返回自定义路径时使用该路径；命令失败时回退 `~/Desktop`。

测试用 Node.js 内置 `node:test`，不引入测试框架依赖。文件系统操作在临时目录中进行，通过注入或环境变量覆盖 `HOME` 避免污染真实用户目录。

## 9. 使用示例

```js
const { app } = require("electron");
const { createShortcut, removeShortcut } = require("electron-linux-shortcut");

// 为当前应用创建桌面快捷方式
await createShortcut();

// 打开某个目录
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

// 卸载
await removeShortcut({ name: "项目文档" });
```

## 10. 非目标

以下内容明确不在本包范围内，实现时不要添加：

*   不检测或修复 `chrome-sandbox` 权限。
*   不探测 `StartupWMClass`（仅默认场景用 `name` 填充）。
*   不提供 CLI。
*   不处理系统级目录（`/usr/share/applications`）。
*   不执行 `sudo` 或任何提权操作。
*   不管理图标主题目录（不复制图标到 `hicolor`）。
*   不支持 Windows 和 macOS。

## 11. 交付物清单

1. 上述包结构的完整源码。
2. `index.d.ts` 类型声明，与第 4 节一致。
3. `README.md`，包含安装、三个 API 的用法示例、非目标说明。
4. 通过第 8 节全部用例的测试文件。
5. `package.json` 含 `name`、`version`、`main`、`types`、`engines`、`scripts.test`，无 `dependencies`。