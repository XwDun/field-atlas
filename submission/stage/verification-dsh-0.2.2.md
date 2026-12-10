# 在 DSH 0.2.2-rc.5 上的加载与核对记录

记录时间：2026-12-03。命令与输出为本机原样，未改动。

## 版本

```
> dsh --version
0.2.2-rc.5

> node --version
v24.19.0
```

## 安装：作为 profile bundle

```
> dsh plugin --profile web add "C:\Users\phrixa\Desktop\第四期\科研-2\plugin"

dependencies:
+ dsh-field-atlas <- ../../../../../Desktop/第四期/科研-2/plugin

Done in 37ms using pnpm v12.26.0
```

安装后 profile 的 `package.json` 记录了 bundle：

```json
"dsh": { "profile": { "bundles": [
  "@deepseek-ai/dsh-base",
  "@deepseek-ai/dsh-web-app",
  "dsh-field-atlas"
] } }
```

首次 `add` 需要 pnpm；本机原先没有 pnpm，`dsh plugin add` 报 `'pnpm' is not recognized`，安装 `pnpm@12.26.0` 后成功。早期 `-Native` 会在缺少 pnpm 时退回 `--patch`；0.5.1 起默认只执行正式 bundle 安装，失败会明确报错，不再静默退回。

## 启动

```
> dsh --profile web --no-open --port 3196

[field-atlas] plugin loaded: field_atlas_build / label / inspect / verify
dsh web: http://127.0.0.1:3196/?token=<redacted>
```

0.2.x 的 Web UI 默认拒绝无 token 请求（不带 token 返回 401）。带启动时打印的 token 请求：

```
GET http://127.0.0.1:3196/?token=...  ->  200, 41120 bytes
```

`--patch` 覆盖层方式在 0.2.2-rc.5 上同样加载成功（`dsh --patch <...>\field-atlas.patch.yml --profile web`），在 0.1.1-rc.2 上已验证。

## 工具注册

```
> node plugin/scripts/smoke.ts
[field-atlas] plugin loaded: field_atlas_build / label / inspect / verify
SMOKE OK: field_atlas_build, field_atlas_label, field_atlas_inspect, field_atlas_verify
```

## 三次核对

```
> node plugin/scripts/atlas-cli.ts verify --atlas artifacts\machine-learning-for-gravitational-waves
PASS — 11/11 checks
ok   artifacts-parse: 25 nodes, 513 papers
ok   unique-arxiv-ids: 513 unique
...

> node plugin/scripts/atlas-cli.ts verify --atlas artifacts\llm-agents-for-scientific-discovery
PASS — 11/11 checks
ok   artifacts-parse: 27 nodes, 455 papers

> node plugin/scripts/atlas-cli.ts verify --atlas samples\gravitational-wave-denoising-sample
PASS — 11/11 checks
ok   artifacts-parse: 5 nodes, 70 papers
```

（`--online` 时多第十二项 `arxiv-recheck`；样例的完整在线输出见 `samples/expected-verify.txt`。）

## 模型驱动的工具调用（headless profile）

插件以 bundle 形式装进 headless profile（`dsh.profile.bundles` 含 `dsh-field-atlas`），配置 `DEEPSEEK_API_KEY` 后由模型自己调用工具。密钥由使用者在会话中提供，**没有写入仓库、缓存或提交包**。

```
> dsh --profile headless 'Call the field_atlas_inspect tool with atlasDir "...\samples\gravitational-wave-denoising-sample"
    and nodeId "n001". Then call field_atlas_verify with the same atlasDir. Answer in exactly three lines: ...'

[field-atlas] plugin loaded: field_atlas_build / label / inspect / verify
深度学习检测与波形建模 (Deep learning detection and waveform modeling) — 31 papers
deep, learning, waveform
PASS — 11/11 checks
```

```
> dsh --profile headless 'Call the field_atlas_build tool with field "Headless demo", concepts [...], maxPapers 70 ...'

[field-atlas] plugin loaded: field_atlas_build / label / inspect / verify
70 papers · 5 nodes · timings: crawl 16.8s · enrich 3.6s · cluster 0.1s · render 0.1s · total 20.6s · http 6 live / 0 cached, peak 5 in flight
```

两次回答里的数字（31 篇、关键词 deep/learning/waveform、11/11、70 篇、5 个节点、分段耗时）只可能来自工具返回值，说明模型确实调用了工具，而不是复述提示词。

未配置密钥时同一条命令会失败，这一条保留在下面，用来说明此前为什么只能验证到「加载 + 注册」：

```
dsh: MISSING_CREDENTIAL: llm-deepseek: no API key for provider route "deepseek-official";
store DEEPSEEK_API_KEY through the credentials service (the web Models page writes it),
or export DEEPSEEK_API_KEY in the launching environment
```

## 0.2.2 契约检查

```
> node plugin/scripts/smoke.ts
[field-atlas] plugin loaded: field_atlas_build / label / inspect / verify
SMOKE OK: field_atlas_build, field_atlas_label, field_atlas_inspect, field_atlas_verify (0.2.2 contract + abort)
```

`smoke.ts` 现在检查：四个工具的 `output.schema` 与 `render` 返回 ContentBlock、`timeoutMs` 为正、`presentCall` 在参数缺失/为空/完整三种情况下都不抛错且给出标题、`presentResult` 从结果首行取标题、只读工具 `isConcurrencySafe === true` 而写盘工具不为 true、以及 `HttpClient` 在已取消的 signal 下立即抛出而不重试。

## 性能 A/B（同一查询、同一台机器、2026-12-03）

查询：`gravitational wave|gravitational-wave` AND `machine learning|deep learning|neural network`，2016-01-01 → 2025-12-31，`maxPapers=500`，两者均无缓存。

| | 改前（`--max-inflight 1 --inspire-delay 600`） | 改后（默认 6 / 450 ms） |
| --- | --- | --- |
| 总耗时 | 54.3 s | 35.2 s |
| crawl（arXiv） | 12.9 s | 18.1 s（网络抖动，非优化项） |
| enrich（INSPIRE） | 39.4 s | 15.4 s |
| 聚类+分析+渲染 | 1.8 s | 1.5 s |

结果一致性：两次运行的 `corpus.jsonl` 哈希均为 `15B87A0564EB12D948C6A6DB7BE0CBDC9971C405005E98660D492AA2D8734D8A`，`tree.json` 均为 `1972AE140676B3D6CB26574C789C1320E713946B6A4E148E260430AEAB60EE66`。

另：200 篇在线构建 38.0 s → 11.9 s；513 篇离线重放 1.9 s（cluster 1.0 s，render 0.4 s，enrich 0.2 s，41 次缓存命中）。

三个既有语料（513 / 455 / 70 篇）在改动后离线重建，`tree.json` 哈希与改动前一致，`verify` 均为 11/11 通过：
`5AE42055…` / `1B5CCD3C…` / `8AB0D7DD…`。

## 本地数据库、综述与方向分析（2026-12-04）

新增 `atlas.db`（`node:sqlite`，无 npm 依赖）与 `review.md`，并给三个语料写入方向分析。离线重建保持 `tree.json` 哈希不变：

| 语料 | tree.json | 数据库 | 方向分析 | verify |
| --- | --- | --- | --- | --- |
| 机器学习 × 引力波 | `5AE42055…`（不变） | 513 papers / 25 nodes / 3627 citations | 18/18 叶子 | PASS 15/15 |
| LLM agents | `1B5CCD3C…`（不变） | 455 papers / 27 nodes / 10 citations | 20/20 叶子 | PASS 15/15 |
| 引力波去噪样例 | `8AB0D7DD…`（不变） | 70 papers / 5 nodes / 130 citations | 4/4 叶子 | PASS 15/15 |

```
$ node plugin/scripts/atlas-cli.ts verify --atlas artifacts/machine-learning-for-gravitational-waves
PASS — 15/15 checks
ok   db-counts: papers 513/513, nodes 25/25, citations 3627, papers without a leaf 0
ok   db-directions: 18/18 leaf directions carry open problems (optional; field_atlas_directions writes them)
ok   review-present: review.md rendered from tree + directions
ok   workbench-present: workbench.html embeds the interactive tree and atlas data

$ node plugin/scripts/atlas-cli.ts query --atlas samples/gravitational-wave-denoising-sample \
    --sql "SELECT p.leaf_id, n.name, count(*) n_papers FROM papers p JOIN nodes n ON n.id = p.leaf_id GROUP BY p.leaf_id ORDER BY n_papers DESC"
leaf_id  name         n_papers
-------  -----------  --------
n001     深度学习检测与波形建模  31
n002     神经后验估计       14
n003     量子压缩与噪声抑制    13
n004     多信使定位与预警     12
```

重跑建图不丢分析：`syncAtlas` 在重写语料派生表前把 `directions` 读入内存，只恢复仍指向有效节点的行。实测（样例语料）：重建 + 重新标注后 `directions.json` 的 SHA-256 前后同为 `8D1882EA…`，`db-directions` 仍为 4/4。

## 交互工作台与 DSH 客户端（2026-12-04，插件 0.4.0）

新增 `workbench.html`（单文件离线页面）与 DSH 原生右栏 Field Atlas 页面。数据源仍是 `tree.json` / `corpus.jsonl` / `atlas.db`，没有单独维护一份前端副本。

真实浏览器（Edge headless，25 节点引力波语料）交互回归：

```
ok initial tree nodes: 25
ok direction click selects tree node: n005
ok inspector follows selection: 候选事件分类与真实性判别
ok open problems rendered: true
ok double click collapses a branch: 25 → 18
ok expand all restores all nodes: 25
ok zoom changes transform
ok search filters direction list: 1
ok SVG export: machine-learning-for-gravitational-waves-tree.svg
ok PNG export: machine-learning-for-gravitational-waves-tree.png (345895 bytes)
ok no browser exceptions: []
```

首次截图发现 SVG `viewBox` 与内部缩放叠加导致二次缩放；已改为屏幕坐标承载交互、图幅坐标只用于导出，并重新截图确认。客户端首次激活失败是因为手写 factory 未返回 `module.exports`；补返回值并加入 `scripts/client-smoke.mjs` 回归后，真实 DSH 0.2.2 页面日志为：

```
[field-atlas] plugin loaded: six tools + interactive workbench
[field-atlas] client loaded: interactive workbench tab
```

`__DSH_BOOT__.entries` 含 `dsh-field-atlas`；`/field-atlas/` 与 `/field-atlas/api/atlas?root=…` 均返回 200。客户端注册原生类型 `dsh-field-atlas/workbench`、kind `field-atlas`、引导页入口与 keyed body；iframe 使用文档相对 URL，兼容 Web 前缀与桌面 `dsh-app://` 转发。

## 安装校验的一个细节

0.2.2 的插件管理在 reconcile 时用 `JSON.parse` 读取已安装包的 `package.json`。带 UTF-8 BOM 的 `package.json` 会让它报
`Cannot validate installed package dsh-field-atlas: SyntaxError: Unexpected token '﻿'`，并拒绝该版本在启动时加载。
本包的 `package.json` 为无 BOM UTF-8（`JSON.parse` 通过），安装后 `dsh --profile web` 正常加载并返回 200。

## 正式桌面安装与主工作台（2026-12-04，插件 0.5.1）

0.5.0 首次以 tarball 装入 desktop profile 后，插件页能够列出包，但组件显示「未运行」。直接导入安装副本得到 Node 24 的明确诊断：

```
Error [ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING]: Stripping types is currently unsupported for files under node_modules
```

0.5.1 随包提供 `lib/` JavaScript，`package.json` 入口改为 `lib/src/index.js`；TS 源码继续保留，运行时仍无 npm 依赖。编译入口从 desktop profile 的实际 `node_modules` 路径导入成功，重启同一 profile 后启动日志为：

```
[field-atlas] plugin loaded: six tools + interactive workbench
```

在真实 DeepSeek Harness 桌面端（不是 mock）通过 CDP 点击界面，最终回归结果：

```
ok desktop client graph entry
ok desktop left sidebar entry
ok desktop main workbench iframe
ok desktop click-through loads atlas: 5
ok desktop installed plugin visible: name=true
ok desktop component no longer marked not running
ok no desktop browser exceptions
```

应用「插件」页的已安装区域可见 `dsh-field-atlas`；左侧 **Field Atlas 科研工作台** 不要求活动 Session，点击后在主区域打开工作台，并成功加载 70 篇 / 5 节点样例。原会话右栏页面继续保留。默认 `install.ps1` 现只执行正式 bundle 安装，失败时不再静默退回不可见的手工 overlay；只有显式 `-Overlay` 才生成开发用 patch。

编译后的 CLI 对三个既有图谱重新执行离线验证，均为 15/15，树哈希未变。

## 生成与查看一体化工作台（2026-12-04，插件 0.6.0）

0.6.0 将 `field_atlas_build` 使用的同一 `buildAtlas` 函数接入主工作台。首页与已有图谱顶部均有「生成图谱」；参数包括研究方向、概念组、时间窗、输出目录、arXiv 分类、论文上限、随机种子与离线缓存重建。后台任务提供阶段、耗时、结果元数据与协作式取消，成功后由页面直接调用同一图谱读取接口，不再需要复制 `atlasDir`。

DSH 0.2.2 的 WebServer `resource` 明确只接受 GET/HEAD，其他方法由宿主返回 405 空响应。因此任务启动与取消采用 GET 操作，并要求当前页面内嵌的随机操作令牌；无令牌请求返回 403。写盘范围仍由表单中的 `outDir` 明确指定，离线 HTML 不获得宿主写盘能力。

无 DSH 的任务 smoke：

```
ok build API validation, progress, completion and result metadata
ok single-writer guard and cooperative cancellation
WORKBENCH BUILD SMOKE OK
```

真实 DSH Web 与真实桌面端分别执行同一端到端流程：从图形表单提交样例参数，在临时输出目录复用样例缓存进行离线构建，等待任务完成并检查自动载入。桌面端结果：

```
ok desktop workbench opens
ok desktop generation form
ok desktop build auto-opens generated atlas: 5 nodes
ok desktop generated artifacts exist
ok no desktop browser exceptions
```

两次运行均实际生成 `atlas.json`、`tree.json`、`atlas.db`、`review.md` 与 `workbench.html`；页面最终显示 70 篇论文、5 节点，无需再次输入生成目录。既有图谱的聚类、成员关系与哈希未修改。

## 自动 LLM 名称与概述（插件 0.7.0）

新增可选且默认开启的生成后标注：通过 `ctx.llm` 与 `agentDefaultModel.currentSelection()` 使用 DSH 当前默认模型，不读取或另存 API key。最多 8 个节点一批，要求模型为每个输入节点返回非空名称与概述；全部校验通过后调用既有 `applyLabels`，不写树结构。根节点也生成领域概述，清单中的标注覆盖率仍按非根节点计算。

每批调用的模型路由、采样参数、系统提示词、用户输入和原始响应保存到 `llm-labels.jsonl`。标注异常或取消时，构建任务返回完成状态、图谱路径和明确警告，保留已生成图谱。

已执行假模型回归：5 个节点均获得非空概述，根节点名称保持领域名，论文成员与子节点数组不变，模型日志存在；任务层同时通过标注成功、标注失败保留图谱、互斥与取消检查。按用户要求，0.7.0 不再继续执行真实模型的桌面回归，直接提交。

## 易用性与模型稳健性（插件 0.8.0）

0.8.0 按 0.7.0 实测问题修改，测试覆盖以下行为：

- **标注批量与截断**：4 节点/批、`maxTokens=6144`；`max-tokens` 时自动二分，单节点提高到 8192。假模型强制首批返回 `max-tokens`，最终 5/5 标注完成，日志保留 `label-error` 与拆分记录。
- **重复与多余条目**：真实 `deepseek-flash` 会重复返回同一节点，并在根批次额外返回一级分支标签。解析器改为忽略重复与多余项，只要求每个输入节点至少出现一次；假模型回归断言 `duplicates=1`、`extra=1` 时仍整批成功。
- **根概述覆盖**：根节点最后生成，输入包含全部一级分支的名称与概述；生成后按真实树检查名称覆盖，缺项自动重写，仍缺则补确定性句子。真实回归中根概述覆盖 4/4 分支，`rootRepaired=false`。
- **一键方向分析**：工作台新增默认勾选的“同时撰写每个叶子方向的分析”，逐叶子写 3 项 open problems、`angles` 与带证据的 `crossDomain`；每叶写完即落盘，失败叶记录后继续，重跑只补缺失项。`llm-directions.jsonl` 保存逐次请求、响应、校验与证据过滤。
- **证据范围**：`field_atlas_directions` 与自动方向分析只接受该节点成员/代表论文的 arXiv id；越界 id 被丢弃并在结果中报告。空 `openProblems`、空 `angles`、空 `crossDomain` 的条目会删除数据库行，不再计为已覆盖。
- **重建清理**：`renderAll` 删除当前树/语料中不存在的 `wiki/nodes/*.md`、`wiki/papers/*.md` 与旧 SVG；假模型在标注前放入 `n999.md` 与 `9999.99999.md`，标注后两者均被删除。
- **只读在线核对**：`verify --online` 使用 `writeCache:false`。在样例副本上对比核对前后 `cache/` 全部文件 SHA-256，7 个文件、0 行差异，结果 16/16。

真实模型回归（非 DSH 运行时，使用与插件相同的 `generateAtlasLabels` / `generateAtlasDirections` 代码和官方 `deepseek-flash` 流式接口）：

```
LABELS {"applied":5,"total":5,"batches":2,"splits":0,"rootRepaired":false,"rootMissing":[]}
DIRECTIONS {"applied":4,"skipped":0,"failed":[],"total":4}
PASS — 15/15 checks
ok labels: 4/4 nodes labelled by the LLM
ok db-directions: 4/4 leaf directions carry open problems
```

产物：`bohrium/v080-real-model/atlas/`。

安装 0.8.0 后的 DSH headless 回归：模型实际调用 `field_atlas_inspect`（n001、n002）、`field_atlas_directions`、`field_atlas_verify`；工具返回 `directions written: 2, cleared: 0`，核对 15/15，`db-directions: 4/4`。轨迹：`bohrium/v080-headless/out.jsonl`。

假模型命令：

```
npm run smoke:label
npm run smoke:directions
npm run smoke:workbench
npm run smoke
npm run smoke:client
```

全部通过。语义正确性仍不在自动核对范围内，节点名称与 open problems 需抽查代表论文。

## arXiv HTML 正文清洗与本地入库（插件 0.9.0，2026-12-10）

0.9.0 新增 `field_atlas_fulltext` 工具与 CLI `fulltext` 子命令。抓取 `arxiv.org/html/<id>v<version>`，版本页 404 时退回无版本 URL；HTML 去掉脚本、样式、导航与标签，保留段落和标题边界，公式优先取 MathML `alttext`。清洗结果写入 `atlas.db` 的 `paper_texts`（`status/source_url/chars/sections/cleaned_text/sections_json/html_sha1/text_sha1/error`）与独立 FTS5 表 `paper_texts_fts`。404/406/410 被视为永久缺页，不再重试；每篇写完立即提交，重跑只补未成功项，`refresh=true` 才重抓。

### 真实 arXiv HTML 回归

在同一 70 篇 QG 图谱（`bohrium/v080-real-model/atlas`）上执行：

```powershell
node lib/scripts/atlas-cli.js fulltext --atlas <...>\v080-real-model\atlas --scope all --refresh
```

结果：

```text
full text: 66/70 papers with cleaned HTML text (3530126 chars)
this run: 70 attempted, 0 skipped, 4 missing HTML, 0 errors
```

4 篇 HTTP 404 记为 `missing`：`2005.04140`、`2007.05889`、`2101.00195`、`2107.03607`。先对 12 篇代表论文执行同一路径，12/12 成功、510,760 字符。库内检查：`paper_texts` 66 条 `ok` + 4 条 `missing`；`paper_texts_fts MATCH 'quantum'` 命中 50 篇、`'gravitational'` 命中 66 篇；`cleaned_text` 中无 `ltx_`、`<p>`、`&amp;` 残留；抓取后 `field_atlas_verify` 仍 15/15。逐篇记录以追加方式写入 `bohrium/v080-real-model/atlas/fulltext.jsonl`，每次运行含 `run-start`/`run-end`。

续跑（不传 `refresh`）：

```text
full text: 66/70 papers with cleaned HTML text (3530126 chars)
this run: 0 attempted, 70 skipped, 0 missing HTML, 0 errors
```

### DSH headless 0.9.0 工具调用

将 0.9.0 安装到 headless profile 后，模型按任务只调用 `field_atlas_fulltext`：

```json
{"type":"tool_call","tool":"field_atlas_fulltext","input":{"atlasDir":"...\\v080-real-model\\atlas","scope":"representatives","limit":1,"offline":true,"refresh":true}}
{"type":"tool_result","status":"completed","result":"full text: 66/70 papers with cleaned HTML text (3530126 chars)\nthis run: 1 attempted, 0 skipped, 0 missing HTML, 0 errors..."}
```

轨迹：`bohrium/v090-headless/out.jsonl`。该次使用既有 `cache/` 离线重写 1 篇，确认工具注册、参数校验、缓存读取与数据库写入均在宿主内成立，未重建图谱。

### 本地 fixture 与数据库同步

`npm run smoke:fulltext` 用本地 HTTP 服务模拟 arXiv HTML，覆盖版本页 404 回退、实体/MathML 清洗、缺 HTML、FTS 命中与二次运行跳过：

```text
FULLTEXT SMOKE OK: 2 cleaned, 1 missing, version fallback, FTS, resume
```

另以临时库验证 `syncAtlas`：重建后保留仍属语料的 `paper_texts` 行，删除已不在语料的正文行与对应 FTS 行（`DB SYNC SMOKE OK`）。`npm run smoke:workbench` 新增“正文入库”阶段检查，`npm run smoke` 覆盖七个工具契约；均通过。

### 安装状态

- 桌面 profile：`dsh-field-atlas@0.9.0`，`lib/src/fulltext.js` 存在，安装副本 smoke 返回七个工具；DSH 桌面在安装后重新启动（主进程启动时间 17:55:00）。
- headless profile：`dsh-field-atlas@0.9.0`，安装副本 smoke 返回七个工具。
- 旧 0.8.0 tarball 与桌面安装目录保留在 `bohrium/desktop-install-backup-20261210-0.9.0/`，可回滚。

## 图形工作台（插件 0.10.0，2026-12-10）

0.10.0 在原有知识树页增加图谱、标注、方向、正文、查询、核对六个工作区；所有写操作与七个工具调用同一实现。安装到桌面与 headless profile 后，用 headless Chrome 打开桌面进程实际提供的 `/field-atlas/` 页面，在 1440×1000 视口完成以下回归：

- 图谱页：六个工作区导航可见，交互树与右侧检查器正常；“检查报告”打开 `field_atlas_inspect` 文本。
- 标注页：修改 n000 的概述并保存，重载后新值仍在；`labels.json` 的其它节点未被覆盖。
- 方向页：保存 n002 的 open problems、判断与跨领域行，重载后仍在；返回 `directions written: 1, cleared: 0`。
- 正文页：以“全部语料、上限 1、重抓”执行真实任务，返回 `1/1 篇尝试，1 篇可查询`；统计仍为 66/70、3,530,126 字符。
- 查询页：执行自带 `LIMIT 3` 的 SQL，渲染 3 行；`npm run smoke:query` 另验证已有 LIMIT、硬上限与写语句拒绝。该轮修复了重复追加 LIMIT 的 `near "LIMIT": syntax error`。
- 核对页：离线核对通过 15/15，逐项状态与原始报告可展开。

页面运行期间无脚本异常、无除 favicon 之外的 HTTP 错误。截图保存在 `bohrium/v010-gui/`（atlas、label、directions、fulltext、query、verify、inspect 七张）。这是一次安装后的界面与主要交互回归，不是人类可用性研究。

安装后的 headless profile 中，模型只调用一次 `field_atlas_query`：

```json
{"tool":"field_atlas_query","input":{"sql":"SELECT count(*) AS ok FROM paper_texts WHERE status='ok'","limit":10}}
{"type":"tool_result","status":"completed","result":"ok\n--\n66"}
```

轨迹：`bohrium/v010-headless/out.jsonl`。

### 安装状态

- 桌面 profile：`dsh-field-atlas@0.10.0`；DSH 桌面已重启，页面 `/field-atlas/` 返回 200。
- headless profile：`dsh-field-atlas@0.10.0`，安装副本 smoke 返回七个工具。
- tarball：`C:\Users\phrixa\.dsh\plugins\dsh-field-atlas-0.10.0.tgz`（216,586 bytes）。
- 0.9.0 tarball 与旧安装目录保留在 `bohrium/desktop-install-backup-20261210-0.9.0/`，可回滚。
