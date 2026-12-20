# Field Atlas — 玻尔科学空间 / DSH 插件

把一个研究方向和一段时间窗变成**可核对的知识树**：arXiv 检索 → INSPIRE 引用增强 → 层次聚类 → LLM 标注 → 方向分析 → arXiv HTML 正文清洗入库 → 静态 wiki（含逐篇证据与 SVG 图）。

## 1.0.0：科学空间侧栏工作台

1.0.0 在 0.10.0 的七工作区基础上适配**玻尔科学空间 0.11.7**。科学空间兼容 DSH 协议中的 `sidebar.panellist + main`、`webServer` 与 `sidebarRightTabs`，因此安装的是同一个包，不需要另写一套前端：

- 安装后在左侧栏出现 **Field Atlas 科研工作台**；主区域以 iframe 打开 `/field-atlas/`，图谱、标注、方向、正文、查询、核对六个工作区保持不变。
- iframe 入口改为**根路径** `/field-atlas/`，适配科学空间的原生路由映射；这一点与 DSH 桌面端的相对路径不同，是本版本的主要兼容性修正。
- `package.json` 增加 `displayName`、作者、关键词与科学空间可读的描述；`dsh.client.platform: "web"`、`exports["./client"]` 与 `dsh.bundle.patch` 保持 DSH 兼容。
- 工作台仍可离线打开 `workbench.html`；侧栏入口与写操作只在科学空间/DSH 中可用。

**科学空间适配检查**：`npm run smoke:scix` 检查 `dsh.client.platform: "web"`、`exports["./client"]`、根路径 iframe 与 `webServer` 路由；真实客户端安装步骤见下文。科学空间 0.11.7 的兼容边界与验证状态记录在提交包的 `README.md` 与 `scix-verification.md`。


## 0.10.0：七个工具收进同一个图形工作台

0.9 之前，标注、方向、正文、查询、核对与节点检查分散在工具调用和命令行里。0.10 在原有知识树页增加一条工作区导航，所有读写能力都落到同一页面，且调用的是与七个工具相同的实现：

- **图谱**：原有交互树、右侧概览 / open problems / 交叉 / 论文四个标签；右侧新增“检查报告”，直接显示 `field_atlas_inspect` 的逐节点证据。
- **标注**：节点列表 + 名称 / 概述 / 注意事项编辑器；保存时合并现有 `labels.json`，不会因只改一个节点而丢掉其它标注，随后重渲染 Wiki、综述、SQLite 与离线 `workbench.html`。
- **方向**：叶子方向列表 + open problems（逐行）、研究判断、置信度和可增删的跨领域行；保存走 `applyDirections`，越界证据 id 仍被丢弃并报告。
- **正文**：显示 `ok/missing/error`、字符数与逐篇状态；可选代表论文或全部语料、上限、重抓、离线缓存，支持后台任务、进度、取消与逐篇状态刷新。
- **查询**：只读 SQL 控制台，内置论文、正文状态、节点规模、FTS 四个示例；查询自动追加硬上限，已有 `LIMIT` 不会被重复追加（0.10 修复），写语句仍被拒绝。
- **核对**：离线核对与在线回查两个入口，显示逐项通过 / 失败、合计与原始报告。
- **生成**：顶部“＋ 生成图谱”保留原建图弹窗；自动标注、方向分析、正文抓取仍可一次勾选。离线 `workbench.html` 保持只读，非图谱工作区会明确提示需在 DSH 中使用。

## 0.9.0：把论文正文变成可查询的本地数据

0.8 解决了“图谱生成后还要手动补分析”的断点；0.9 把正文也纳入同一条链路。arXiv 的 HTML（LaTeXML）是无需自己解析 PDF 就能拿到结构化正文的入口，插件现在直接抓它、清洗、落库：

- **新工具 `field_atlas_fulltext`**：按 `scope=representatives`（每节点最多 3 篇，默认）或 `scope=all` 抓取 `arxiv.org/html/<id>`，写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`。正文按段落/标题还原，公式取 MathML 的 `alttext`，脚本、导航、样式和重复标签全部剥掉。
- **正文与元数据分表、可续跑**：每篇写完立即提交；`status=ok/missing/error` 区分“已入库”“arXiv 无 HTML”“网络失败”。重跑只补未成功的论文，`refresh=true` 才重抓。`html_sha1` 与 `text_sha1` 记录原始页与清洗文本的指纹。
- **缺 HTML 不拖垮整次运行**：404/406/410 是永久状态，HTTP 层不再对它们重试四次；一篇没有 HTML 的论文只记一行 `missing`，继续下一篇。
- **全文可检索**：`paper_texts_fts` 是独立 FTS5 表，`field_atlas_query` 可直接 `MATCH` 正文；`paper_texts.sections_json` 保存章节标题、层级与字数。
- **工作台可选、默认不拖慢建图**：构建对话框新增“生成后抓取代表论文的 arXiv HTML 正文”复选框，默认关闭；勾选后阶段进度条显示“正文抓取与入库”，约 2–4 分钟。全部论文用 CLI 或工具显式指定 `scope=all`。
- **实测**：70 篇量子引力语料中的 12 篇代表论文全部有可用 HTML，清洗后 510,760 字符，0 缺页、0 错误；本地 fixture smoke 另覆盖版本号 404 回退、缺 HTML、FTS 与续跑。

## 0.8.0：把多步流程收进一次点击

0.7 的实测暴露了几处会中断研究流程的问题，0.8 按“研究者只填一次表、其余自动完成”重排：

- **一次生成名称、概述与方向分析**：工作台新增“同时撰写每个叶子方向的分析”复选框，默认与标注一起勾选。生成后自动调用当前默认模型写 `open problems`、`angles`、`crossDomain`，不再需要另开会话手动调用 `field_atlas_directions`。
- **标注不再因输出截断整批丢失**：批量由 8 降到 4，输出上限 6144；遇到 `max-tokens` 自动二分重试，单节点再提高到 8192。日志记录每次拆分与失败原因。
- **根概述不再漏一级分支**：根节点最后生成，提示词直接列出全部一级分支的名称与概述；生成后再做一次覆盖检查，缺哪个分支就自动重写，仍缺时用确定性句子补齐。
- **方向分析可续跑、可取消、证据受限**：每个叶子单独一次请求，写完即落盘；失败的叶子记录后继续下一个，重新运行只补缺失项，不覆盖已有分析。跨领域证据只接受该叶子代表论文的 arXiv id，越界 id 会被丢弃并在结果中报告。
- **空方向不再算“已覆盖”**：`applyDirections` 与 `verify` 只统计带非空 `openProblems` 的叶子；显式清空会删除数据库行，而不是留下空记录。
- **重建不再留旧页面**：`renderAll` 会删除当前树/语料中已不存在的 `wiki/nodes/*.md`、`wiki/papers/*.md` 与旧图，避免小语料重建后仍能点到旧节点。
- **在线核对只读**：`verify --online` 使用 `writeCache: false`，回查 arXiv 不再改写 `cache/`，核对前后缓存哈希一致。
- **状态可见**：构建对话框增加阶段进度条；标注、方向分析与取消都在同一状态栏显示，关闭窗口任务仍继续。
- **表单记住上次输入**：研究方向、概念组、时间窗、上限、种子、分类与选项保存在本地，下次打开自动回填。

## 环境

| 项 | 要求 | 本机验证 |
| --- | --- | --- |
| 玻尔科学空间 | 0.11.7（DSH 兼容协议） | 是：见 `scix-verification.md` |
| DSH | 0.2.2-rc.5（当前最新） | 是：bundle 安装后 `[field-atlas] plugin loaded`，Web UI 带 token 返回 200 |
| DSH（旧版） | 0.1.1-rc.2 | 是（`--patch` 覆盖层方式加载） |
| Node | ≥ 22.6（`node:sqlite`；开发源码可直接用 Node 24 运行） | v24.19.0 |
| 依赖 | 运行时无 npm 依赖；包内已带编译后的 `lib/` JavaScript，无需用户构建 | — |
| 网络 | `export.arxiv.org`、`inspirehep.net`、`arxiv.org/html`（仅正文抓取时） | 是 |

arXiv 官方建议请求间隔 ≥3 s，`src/http.ts` 对 `export.arxiv.org` 与 `arxiv.org` 都内置 3.2 s；INSPIRE 0.6 s。全部响应写入 `cache/`，因此重放不需要网络。

## 安装

### 玻尔科学空间 0.11.7（本次比赛入口）

1. 打开科学空间桌面客户端 → **智能体广场 → 插件 → 添加插件 → 安装本地插件**。
2. 选择 `dsh-field-atlas-1.0.0.tgz`；安装完成后在插件页启用 `dsh-field-atlas`。
3. 重启客户端。左侧栏出现 **Field Atlas 科研工作台**，点击后主区域打开六工作区。
4. 如果客户端提示插件需要重启，按提示重启；不要用浏览器直接打开临时端口，端口只在客户端内有效。

也可以在已打开的本地任务中让 Agent 安装：

```text
plugin_manager install_bundle target="<解压目录>/dsh-field-atlas-1.0.0.tgz"
```

`package.json` 已声明 `dsh.bundle.patch → ./cordis.patch.yml`，安装后自动写入 profile 的 `dsh.profile.bundles`；科学空间与 DSH 共用这个入口。

### 桌面端（DSH 正式插件入口）

在左侧 **插件 → 添加插件 → 安装第三方插件** 中选择本仓库 `plugin/` 的绝对路径，安装后启用。插件页的「已安装插件」会出现 `dsh-field-atlas`；左侧同时出现 **Field Atlas 科研工作台**，点击即在主区域打开工作台，不需要先创建会话。

桌面 profile 由 Electron 独占管理，`dsh plugin --profile desktop add` 会被拒绝，应使用上述应用内流程。不要再用文件路径 insert 代替正式安装。

### 方式一：作为 profile bundle（命令行 / Web，DSH 0.2.x 推荐）

`package.json` 声明了 `dsh.bundle.patch → ./cordis.patch.yml`，因此安装后会被写进 profile 的 `dsh.profile.bundles`，启动时自动加载，不需要 `--patch`：

```powershell
dsh plugin --profile web add "<仓库绝对路径>\plugin"
dsh --profile web
```

首次 `add` 需要 pnpm 在 PATH 上（`npm install -g --allow-scripts=pnpm pnpm@latest`）。安装成功的标志是 profile 的 `package.json` 中出现 `dsh.profile.bundles: [..., "dsh-field-atlas"]`。

### 方式二：`--patch` 覆盖层（无需 pnpm，兼容 0.1.x）

```powershell
cd plugin
.\install.ps1 -Overlay        # 仅开发/旧版：生成 patch；默认命令是正式 bundle 安装
dsh --patch "<DSH_HOME>\profiles\web\field-atlas.patch.yml" --profile web
```

**Windows 注意**：覆盖层里 DSH 以 ESM specifier 加载插件，`name` 必须是 `file:///C:/.../src/index.ts`；直接写 `C:\...` 会报 `ERR_UNSUPPORTED_ESM_URL_SCHEME`。`install.ps1` 会自动转换。方式一不受此限制，因为它按包名解析。

## 七个工具

| 工具 | 主要参数 | 作用 |
| --- | --- | --- |
| `field_atlas_build` | `field`, `concepts`, `from`, `to`, `outDir`, `categories?`, `maxPapers?`, `offline?`, `seed?` | 检索、聚类、分析、渲染 wiki，同步 SQLite 与综述草稿，返回结构摘要 |
| `field_atlas_label` | `atlasDir`, `labels[{nodeId,name,summary,note?}]` | 写入 LLM 标注，重渲染 wiki、数据库与综述（不改结构） |
| `field_atlas_directions` | `atlasDir`, `directions[{nodeId,openProblems,angles?,crossDomain?,confidence?}]` | 为细分方向写入 3 条 open problems、思考与跨领域交叉；证据 id 限定在该节点内，重生成 `review.md` |
| `field_atlas_fulltext` | `atlasDir`, `scope?`, `limit?`, `refresh?`, `offline?` | 抓取 arXiv HTML，清洗正文，写入 `paper_texts` 与 `paper_texts_fts`；缺 HTML 记 `missing`，可续跑 |
| `field_atlas_query` | `atlasDir`, `sql`, `limit?` | 只读 SQL 查询 `atlas.db`，返回文本表 |
| `field_atlas_inspect` | `atlasDir`, `nodeId?` | 读节点证据：关键词与权重、代表论文摘要、上升词、结构信号、已写分析 |
| `field_atlas_verify` | `atlasDir`, `online?` | 15 项一致性检查；`online` 额外回查 arXiv，共 16 项 |

### concepts 语法

不同概念组之间是 **AND**，同一组内用 `|` 表示 **OR**（同义写法、相关术语）：

```
concepts = ["gravitational wave|gravitational-wave",
            "machine learning|deep learning|neural network"]
```

等价于 `(abs:"gravitational wave" OR ti:...) AND (abs:"machine learning" OR ...)`。字段名必须是英文短语，arXiv 摘要以英文为主。

## 一次典型会话

最省事的方式是在工作台勾选模型步骤，生成结束后图谱、名称、概述与方向分析都已就位；需要正文时再勾选“抓取代表论文的 arXiv HTML 正文”。下列工具调用用于复核、修正自动结果或扩大正文范围。

1. `field_atlas_build` — 得到摘要：一级结构、叶子方向（含 id 与关键词）、结构信号。
2. 对可疑或关键的节点调用 `field_atlas_inspect`，读代表论文摘要再判断；它返回的证据 id 可直接用于下一步。
3. 用 `field_atlas_label` 一次性写入全部节点的名称、2–4 句概述与注意事项。
4. 用 `field_atlas_directions` 为每个叶子写 3 条可判定的 open problems、思考与跨领域交叉；`review.md` 随之重生成。重新调用某节点会替换该节点，空条目会清除它。
5. 用 `field_atlas_fulltext` 抓正文：默认抓每节点代表论文，`scope: "all"` 覆盖整个语料；每篇按 arXiv 礼貌间隔串行，已成功的论文重跑时跳过。
6. `field_atlas_verify`（加 `online: true`）确认 16 项检查通过（离线 15 项）；`db-directions` 一行给出带 open problems 的叶子数。
7. 需要取数时用 `field_atlas_query` 查 `atlas.db`：正文用 `SELECT title, substr(cleaned_text,1,800) FROM paper_texts WHERE paper_id='...'`，检索用 `SELECT paper_id, snippet(paper_texts_fts,2,'[',']','…',20) FROM paper_texts_fts WHERE paper_texts_fts MATCH 'entanglement'`。`survey.md` 由研究者自己写，工具只给结构、证据与正文。

## 交互工作台

每个图谱都会生成 **`workbench.html`**：单文件、数据与代码全部内嵌，双击即可离线查看。DSH 0.2.x 左侧有全局 **Field Atlas 科研工作台** 按钮，点击即在主区域打开；已有会话的右栏也保留 Field Atlas 页面。

- **生成与查看同页**：顶部「＋ 生成图谱」打开原建图表单，填写研究方向、英文概念组、时间窗、输出目录、分类、论文上限与随机种子；可勾选离线缓存重建。表单会记住上次输入。页面用进度条显示构建、标注、方向分析与正文入库阶段和耗时，可取消任务，完成后自动打开新图谱，不再复制 `atlasDir`。
- **六个工作区**：导航栏分为图谱、标注、方向、正文、查询、核对。图谱保留交互树与右侧证据；标注和方向是可直接修改并保存的编辑器；正文、查询与核对是各自的全宽面板。所有写操作使用页面级随机令牌，并与七个工具调用同一实现。
- **标注编辑器**：列出全部节点及标注状态，编辑名称、概述、注意事项。保存时把新条目合并进现有 `labels.json`，不会因为只改一个节点而覆盖其它标注；随后重写 `tree.json`、Wiki、`review.md`、SQLite 和 `workbench.html`。
- **方向编辑器**：列出叶子方向，逐行编辑 open problems、研究判断、置信度，并可增删跨领域行（领域、机制、证据 arXiv id）。证据仍限定在该节点成员内。
- **正文面板**：展示 `paper_texts` 的 ok/missing/error、字符数与逐篇状态；可选择代表论文或全部语料、设置上限、重抓与离线缓存，启动后台任务并取消，完成后自动刷新统计。
- **查询与核对**：只读 SQL 控制台带四个示例和结果表，自动追加硬上限且兼容用户已有 `LIMIT`；核对面板可离线或在线回查，逐项显示通过/失败与原始报告。
- **节点检查**：右侧检查器的“检查报告”直接调用 `field_atlas_inspect`，显示关键词权重、代表论文摘要、上升词、结构信号和已写分析。
- **一键模型步骤**：建图表单默认勾选“生成后自动撰写节点名称与概述”和“同时撰写每个叶子方向的分析”。标注按 4 个节点一批生成 `label.name` / `label.summary` / `label.note`，包括根节点概述；遇到输出截断自动拆分重试。方向分析逐叶子写 3 条 open problems、思考与跨领域交叉，通常需 1–4 分钟。模型输入、路由与原始响应分别保存为 `llm-labels.jsonl`、`llm-directions.jsonl`。任一步失败都会保留并打开已生成图谱，状态栏给出缺失项与重试建议。
- **打开已有图谱**：在首页粘贴包含 `atlas.json` 的目录；已有页面可刷新同一图谱。

- 中央树：滚轮缩放、空白拖拽、单击选中、双击或 `+/−` 折叠节点、一键展开/折叠、适应画布。
- 左栏：按一级方向分组的细分方向列表；按名称、关键词或节点编号搜索，点击后定位中央树。
- 右栏：概览、Open problems、交叉、论文四个面板；数值与 `tree.json` 一致，方向判断与 `atlas.db` 的 `directions` 一致。
- 导出：当前树可保存为 SVG 或 2× PNG。页面遵循系统浅色/深色模式。

构建结果会给出 `workbench:` 路径；`label` 和 `directions` 更新数据时会同步重生成该文件。DSH 页面使用 `/field-atlas/`、`/field-atlas/api/atlas`、`/api/label`、`/api/directions`、`/api/fulltext`、`/api/query`、`/api/inspect` 与 `/api/verify`。图谱读取只访问用户指定的 atlas 目录；构建只写入表单指定的 `outDir`（留空为文档/FieldAtlas）。DSH 0.2.2 的 resource 路由仅接受 GET/HEAD，因此开始/取消/保存使用带页面级随机操作令牌的 GET 操作；外部链接不能在缺少令牌时触发写盘。离线 `workbench.html` 不含宿主能力，只提供查看与导出，非图谱工作区会提示需在 DSH 中使用。

## 产物

```
<outDir>/<slug>/
  atlas.json          查询、语料统计、结构信号、标注覆盖、文件清单
  corpus.jsonl        每篇论文（含 INSPIRE recid、总被引、语料内 cites/citedBy）
  tree.json           节点：成员、关键词与 c-TF-IDF 权重、年度分布、上升词、代表论文
  subdirections.json  叶子方向的可机读表（供其它工具/Skill 消费）
  graph.json          语料内引用边
  atlas.db            SQLite 本地库：papers/nodes/citations/signals/directions/paper_texts + FTS5 全文索引
  review.md           人类可读综述：领域地图、逐方向数据观察 + open problems + 思考 + 交叉
  workbench.html      可离线打开的交互工作台：可缩放/折叠树、搜索、节点证据、SVG/PNG 导出
  directions.json     已写入的方向分析（与 atlas.db 的 directions 表一致）
  labels.json         最近一次 LLM 标注
  llm-labels.jsonl    自动标注的模型路由、提示词、输入、原始响应与截断重试记录
  llm-directions.jsonl 自动方向分析的逐叶子请求、响应、校验结果与证据过滤记录
  fulltext.jsonl      追加式正文运行日志：run-start/run-end 与每篇 arXiv id、状态、URL、字数、错误
  run.log             每次 HTTP 请求、缓存命中与阶段计数
  cache/              原始响应（离线重放的依据）
  wiki/
    index.md          语料说明、知识树、叶子表、结构信号、读图说明
    tree.md           完整树
    timeline.md       年度 × 一级节点
    graph.md          语料内被引排行
    nodes/nNNN.md     节点页：概述、关键词、指标、年度、上升词、代表论文、全部论文
    papers/<id>.md    单篇卡片：arXiv/DOI/INSPIRE 链接、摘要、归属路径
    figures/*.svg     treemap、年度构成、跨簇引用耦合
```

### 本地数据库

`atlas.db` 用 Node 内置的 `node:sqlite` 打开，不引入 npm 依赖。每次 build 重写语料派生表（papers / nodes / citations / signals / FTS），并保留仍指向有效节点的 `directions`（LLM 写的判断），因此重跑建图不会丢掉已有分析。可直接用 `sqlite3` 或 `field_atlas_query` 查：

```sql
SELECT leaf_id, count(*) FROM papers GROUP BY leaf_id ORDER BY 2 DESC;
SELECT year, count(*) FROM papers GROUP BY year ORDER BY year;
SELECT title FROM papers WHERE papers_fts MATCH 'glitch' LIMIT 10;
SELECT node_id, confidence FROM directions;
SELECT paper_id, status, chars, sections FROM paper_texts ORDER BY chars DESC;
SELECT paper_id, snippet(paper_texts_fts, 2, '[', ']', '…', 20)
  FROM paper_texts_fts WHERE paper_texts_fts MATCH 'entanglement' LIMIT 10;
```

`paper_texts` 每篇一行：`paper_id`、`title`、`status`（`ok` / `missing` / `error`）、`source_url`、`version`、`http_status`、`chars`、`sections`、`html_sha1`、`text_sha1`、`cleaned_text`、`sections_json`、`fetched_at`、`error`。`paper_texts_fts` 的 `body` 列是清洗后正文，`title` 是论文标题；FTS 与正文同步更新，`syncAtlas` 会删除已不在语料中的旧行。正文抓取不修改 `papers`、`nodes` 或 `directions`，重建图谱不会丢掉已入库的正文。

`review.md` 由 `tree.json` + `directions` 生成：数字与信号可回溯到论文，「Open problems / 思考 / 交叉」来自 `field_atlas_directions`，并标注把握程度（`grounded` / `tentative`）。

## DSH 0.2.x 工具契约

七个工具按 0.2.x 的 `ToolDefinition` 注册（裸对象，不依赖 harness 包的运行时导入）：

| 契约字段 | 本插件的用法 |
| --- | --- |
| `output.schema` + `output.render` | 规范值声明为 string，`render` 返回 `ContentBlock[]`；模型看到的是紧凑摘要，不是 JSON |
| `timeoutMs` | build 900 s、label 300 s、directions 120 s、fulltext 1800 s、query 60 s、verify 300 s、inspect 120 s |
| `execute(args, exec)` | `exec.signal` 传入 HTTP 层：请求、重试退避、并发排队都可中断，取消后不再重试 |
| `presentCall` / `presentResult` | 工具卡标题（如「建图：ML for gravitational waves」、结果首行摘要），参数缺失时也不抛错（UI 重放会调用） |
| `isConcurrencySafe` | `inspect` / `verify` / `query` 为只读，标 `true`；`build` / `label` / `directions` / `fulltext` 写盘，标 `false` |

## 性能

- 网络层按主机**预留请求起点**，而不是「等上一个请求结束再等 N 毫秒」：INSPIRE 批次并发（起点间隔 450 ms，在途上限 6），arXiv 仍按官方礼貌要求 3.2 s 串行。
- 正文抓取与元数据抓取分开：默认 `scope=representatives` 只抓每节点代表论文（约 12–45 篇，2–4 分钟），`scope=all` 才遍历全语料；500 篇约 27 分钟，这是 arXiv 请求间隔的下限，不是插件开销。
- 实测（同机同日）：500 篇同一查询 54.3 s → 35.2 s（INSPIRE 富化 39.4 s → 15.4 s）；200 篇 38.0 s → 11.9 s；离线重放 513 篇 1.9 s。
- 提速不改变结果：A/B 两次运行的 `corpus.jsonl`、`tree.json` 哈希一致。
- 缓存键只取决于 URL，因此 15 篇一批的 INSPIRE 批次划分保持原样——既有语料的 `cache/` 仍可离线重放。
- 每次构建把分段耗时写入 `atlas.json` 的 `timings` 与摘要末行（crawl / enrich / cluster / render / http 计数）。

## 可靠性与复现

- 论文先按 arXiv id 排序再向量化，k-means 用固定种子与两种初始化（farthest-first + k-means++）取最优；同一语料两次离线构建的 `tree.json` 逐字节一致（已验证）。
- `field_atlas_verify` 检查：arXiv id 唯一与格式、叶子覆盖与互斥、节点规模一致、代表论文属于本节点、INSPIRE 标题一致性（区分“改名”与“错配”）、被引数为非负、wiki 内部链接全部可达、标注覆盖率、带非空 open problems 的叶子数；`online` 时抽样回查 arXiv 标题，且不改写缓存。
- 引用层只在 INSPIRE 覆盖率 ≥25% 且语料内引用边 ≥30 时启用；否则显式标注“引用层未启用”，不输出边界信号。

## 已知限制

- 簇边界由词汇驱动：同一科学问题的不同表述可能被拆到两簇，反向地，共享 `model/data/analysis` 的异构论文会被合并。
- 质心余弦会产生假边界（语料中 `survey` 类文本尤其明显），因此边界信号必须回到代表论文核对。
- INSPIRE 覆盖 hep-th/hep-ph/gr-qc/astro-ph；`cs.*` 语料的引用层通常自动关闭，此时只有结构信号、没有引用信号。
- 时间窗 ≤3 年时，“增长”主要由领域整体扩张驱动，不能用于方向间比较。
- LLM 标注与方向分析可能与论文内容不符；`verify` 只能检查覆盖率、证据 id 是否属于该节点与链接，不能检查语义，需抽查代表论文。
- 方向分析按叶子逐次调用模型，叶子越多耗时越长；模型不可用时不影响图谱、wiki 与数据观察，重新运行只补缺失叶子。
- 正文抓取只使用 arXiv 的 HTML（LaTeXML）；没有 HTML 的论文记为 `missing`，不会回退到 PDF 解析。公式优先取 `alttext`，复杂排版可能丢失上下标或图表内文字；`sections_json` 依赖 LaTeXML 的标题结构，部分论文（正文用行内小标题）章节粒度较粗。
- 正文抓取受 arXiv 3.2 s/请求限制：70 篇全量约 4 分钟，500 篇约 27 分钟；工作台默认只抓代表论文，避免把每次建图拖长。
- `review.md` 里的 open problems / 思考 / 交叉是判断而非测量，只有「数据观察」是算出来的；`confidence` 标 `tentative` 的段落需要读原文确认。
- 左侧主工作台不要求会话；右栏作为备选视图，只在已有会话时提供。首次打开需要粘贴一次 `atlasDir`。
- `node:sqlite` 需要 Node ≥22.5；DSH 0.2.x 自带 Node 24，0.1.x 若用更老的 Node 就没有数据库（其余产物不受影响）。
- `field_atlas_query` 的只读限制是语句白名单（SELECT/WITH/EXPLAIN + 关键字拒绝），不是数据库级沙箱；不要把它当作不可信 SQL 的隔离层。
- 在线构建的时间下限由 arXiv 的 3.2 s/请求决定（500 篇约 12–18 s 只用于抓取），不宜再压缩。

## 开发

```powershell
npm install --ignore-scripts                 # 仅开发依赖 TypeScript
npm run build                               # 生成随包提交的 lib/（安装者无需执行）
npm run smoke                               # 编译入口的 0.2.2 契约、presenter、并发与取消
npm run smoke:label                         # 假模型：批量标注、截断自动拆分、根概述覆盖、旧 wiki 清理
npm run smoke:directions                    # 假模型：逐叶子方向分析、证据过滤、续跑与覆盖统计
npm run smoke:fulltext                      # 本地 arXiv HTML 服务：版本回退、清洗、缺 HTML、FTS、续跑
npm run smoke:workbench                     # 一键标注 + 方向分析 + 正文入库的任务编排、单任务互斥与取消
npm run smoke:query                         # SQL 控制台：已有 LIMIT、硬上限与写语句拒绝
node scripts/client-smoke.mjs               # 左侧主面板、右栏、模块导出与桌面 URL
node scripts/atlas-cli.ts build --field "demo" --concepts "gravitational wave,machine learning" `
  --from 2020-01-01 --to 2022-12-31 --out ..\samples --max 60   # 无 DSH 的同一条代码路径
node scripts/atlas-cli.ts fulltext --atlas <dir> --scope representatives
node scripts/atlas-cli.ts fulltext --atlas <dir> --scope all --limit 500
node scripts/atlas-cli.ts build ... --max-inflight 1 --inspire-delay 600   # 复现改前的串行行为，用于 A/B
node scripts/atlas-cli.ts verify --atlas <dir> --online
```

无界面运行 DSH 时，任务文本用 stdin 传入（`dsh headless -`，PowerShell 下配合 `Start-Process -RedirectStandardInput`）；把任务直接写成位置参数会被 shell 改写。自动标注与方向分析需要当前默认模型，headless 子进程不继承桌面凭据，需在子进程环境变量中设置 `DEEPSEEK_API_KEY`，值从本机凭据库读取，不写入仓库或日志。

源码：`src/arxiv.ts`（检索与 Atom 解析）、`src/inspire.ts`（引用图）、`src/text.ts`（分词与 TF-IDF）、`src/cluster.ts`（球面 k-means 与层次划分）、`src/analyze.ts`（关键词、增长、边界信号）、`src/wiki.ts`、`src/figures.ts`、`src/fulltext.ts`（arXiv HTML 抓取、清洗与 SQLite/FTS 入库）、`src/atlas.ts`（编排）、`src/workbench.ts` + `src/workbench.browser.js` + `src/workbench.css`（交互工作台与只读路由）、`client.js`（DSH 左侧主工作台与右栏入口）、`src/index.ts`（工具注册）。安装入口使用包内已编译的 `lib/src/index.js`。
