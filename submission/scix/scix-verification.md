# 科学空间 0.11.7 兼容性记录

测试日期：2026-12-11。客户端：`C:\Program Files\玻尔·科学空间\versions\0.11.7-95aa29e0b98a-required-1849424-update\scix.exe`，`scix-version.json` 中 `version: 0.11.7`。宿主 Node：`brain-node.exe v24.22.1`。

## 已执行的检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 包 manifest 是科学空间可读的 DSH bundle | `dsh.client.platform=web`、`exports["./client"]`、`dsh.bundle.patch` 均在 | `plugin/package.json` |
| 原生侧栏入口 | `sidebar.panellist` 注册 `field-atlas`，`main` 注册同一 key 的 iframe | `plugin/client.js` |
| 工作台 iframe 根路径 | `new URL('/field-atlas/', document.baseURI)` | `plugin/client.js` |
| `webServer` 路由 | `kind: prefix`, `path: /field-atlas` | `npm run smoke:scix` |
| 工作台页面 | `/field-atlas/` 返回 200，含 `data-view="query"` 与操作令牌 | `npm run smoke:scix` |
| 样例 API | `/field-atlas/api/atlas?root=...` 返回 `field-atlas/workbench/1`，500 篇 | `npm run smoke:scix sample/atlas` |
| 本地安装 | `pnpm add file:.../dsh-field-atlas-1.0.0.tgz --offline --force` 把 `dsh-field-atlas@1.0.0` 写入科学空间 `~/.bohrium/plugins/home/profiles/web` | 安装日志见下 |

`npm run smoke:scix` 的完整输出：

```text
SCIENCE SPACE SMOKE OK: dsh-field-atlas@1.0.0, route /field-atlas, 500 papers
```

## 未完成的检查

科学空间客户端的“智能体广场 → 插件 → 安装本地插件”是 GUI 路径。本次已把同一 `.tgz` 安装进 `profiles/web`，但自动化环境没有完成侧栏图标的点击回归：窗口前台被浏览器占用，脚本无法可靠把科学空间窗口置于前台。因而本提交**不声称**已经在 0.11.7 图形界面中完成六工作区点击；评审按 `README.md` 的安装步骤在客户端中安装后，可复核入口与页面。

DSH 0.2.2-rc.5 的真实安装与六工作区回归已完成，截图在 `evidence/`，用同一套 `client.js` / `webServer` 路由，可作为界面实现的独立验证。

## 兼容性边界

- 科学空间用 `sidebar.panellist + main` 承载独立工作台；如果宿主未提供 `webServer`（headless profile），工具仍注册，但工作台路由不挂载，`client.js` 的侧栏入口也不会激活。
- 工作台使用本地绝对路径读取 `atlas.json`；首次打开样例需要在“打开已有图谱”中输入路径，这是宿主文件权限模型决定的，不是登录态。
- `node:sqlite` 需要 Node ≥22.6；科学空间自带 Node 24.22.1，满足要求。
- 运行 `pnpm add` 只写 profile，不写宿主程序目录；可以用 `plugin_manager remove_bundle` 卸载，数据仍留在图谱目录。

## 0.11.12 实测（2026-12-20）

当前本机客户端为 **0.11.12**（`versions/0.11.12-cdeed2a91fce-required-1939668-update`）。通过科学空间插件管理器执行 `install_bundle` 安装 `dsh-field-atlas@1.0.0`，返回 `application: applied`、`warnings: []`；运行时列表为 `enabled: true`，客户端为 `dsh-field-atlas@1.0.0`，无 `activationErrors`。

首次打开工作台时，`/api/v1/plugin-http/field-atlas/` 报错 `i.handler is not a function`。原因是 0.11.12 的 `webServer.register` 要求 Node `(req,res)` 的 `handler`，而 1.0.0 只提供 DSH 的 `resource(Request)=>Response`。已在 `registerWorkbenchRoutes` 增加宿主能力分支：存在 `registerFetch` 时把 Fetch 资源适配为 Node handler，否则保留原 `resource` 路径；修复版重新打包为 `dsh-field-atlas-1.0.0.tgz`（SHA-256 `09c7a2a25988403be378cbca67821e643c91f609e3474edf8201397871a29298`）并覆盖安装。

修复后验证：

- `GET /api/v1/plugin-http/field-atlas/` 返回 `200 OK`，`content-type: text/html; charset=utf-8`；
- `GET /api/v1/plugin-http/field-atlas/api/atlas?root=<样例绝对路径>` 返回 `field-atlas/workbench/1` 与 500 篇论文；
- 科学空间日志：`[field-atlas] plugin loaded: seven tools + interactive workbench`；
- 配套 Skill：`~/.bohrium/skills/field-atlas/SKILL.md`。

本次未做 0.11.12 侧栏入口的自动化点击截图；页面路由与 API 已通过宿主代理实测。
