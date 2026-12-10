# 提交物说明：个人科研插件 — 领域测绘工作台（Field Atlas）

赛题：`challenge-cc48cba0` 个人科研插件：改进你自己的科研工作流程
环境：**DSH 0.2.2-rc.5**（当前最新）、Node v24.19.0、Windows 11；插件运行时无 npm 依赖，包内已带编译 JS，用户无需构建。0.1.1-rc.2 上亦通过。

## 一句话

输入研究方向与时间窗，插件从 arXiv 取语料、用 INSPIRE 补引用关系、把论文组织成知识树，同时写出一个可查询的 SQLite 本地库和一份人类可读综述；可进一步抓取 arXiv HTML、清洗正文并写入本地全文索引。综述里每个细分方向都带 open problems、判断与跨领域交叉。结构由固定算法决定，判断由模型写并标注把握程度，因此两类内容可以分开核对、都能落回到具体 arXiv 编号。

## 文件与阅读顺序

1. `README.md` — 为什么做（真实困难、原做法卡在哪）、能力、安装与运行、可靠性设计、实际产出、局限。**先读这个。**
2. `field-atlas-0.10.0.zip` — 完整交付包：`plugin/`（TS 源码 + 已编译 `lib/` + 交互工作台 + bundle/client 声明 + 安装脚本）、`skill/`（把使用流程固定成 Skill）、`samples/`（70 篇离线样例 + 预期核对输出 + 已写入的方向分析 + 离线交互树）、`artifacts/`（真实运行产物与验证记录，含 0.8.0 真实模型回归、0.9.0 正文入库回归与 0.10.0 图形工作台回归）。
3. `survey.md` — 机器学习 × 引力波语料的研究备忘：结构表、18 个叶子方向、四条边界信号的逐条可信度判断、三个带否证条件的候选选题。它与插件生成的 `review.md` 分工不同：前者是研究者的判断，后者是可重生成的综述。
4. `tree.png` — 该语料知识树的渲染预览（由插件生成的 SVG 转成 PNG）。
5. `workbench.png` — 25 节点交互工作台的实际浏览器截图；交互回归记录见 `verification-dsh-0.2.2.md`。
6. `desktop-workbench.png` — 正式安装后，真实桌面端左侧一键进入主工作台的截图。
7. `desktop-build-form.png` — 同一工作台内的图谱生成表单。
8. `desktop-integrated-build.png` — 表单生成完成后自动打开新图谱的桌面实测截图。
9. `desktop-v010-atlas.png` — 0.10.0 安装后的图谱工作区，顶部六个工作区与节点检查入口。
10. `desktop-v010-label.png` — 标注工作区：节点列表与名称/概述/注意事项编辑器。
11. `desktop-v010-fulltext.png` — 正文工作区：统计、抓取范围与逐篇状态。
12. `desktop-v010-query.png` — 查询工作区：只读 SQL 控制台与结果表。

## 桌面端正式安装（DSH 0.2.x）

解压后在应用左侧选择 **插件 → 添加插件 → 安装第三方插件**，选择 `plugin/` 的绝对路径并启用。「已安装插件」出现 `dsh-field-atlas`，左侧出现 **Field Atlas 科研工作台**；点击直接在主区域打开，不要求先创建 Session。桌面端已实测：插件卡片可见、组件运行；在同一工作台填写表单并生成 70 篇 / 5 节点样例，完成后自动打开新树，无浏览器异常。

## 命令行 / Web 两步运行（DSH 0.2.x）

```powershell
dsh plugin --profile web add "<仓库绝对路径>\plugin"   # package.json 声明 dsh.bundle.patch
dsh --profile web
```

安装成功后 profile 的 `package.json` 出现 `dsh.profile.bundles: [..., "dsh-field-atlas"]`，启动即加载，不需要 `--patch`。首次 `add` 需要 pnpm（`npm install -g --allow-scripts=pnpm pnpm@latest`）。

启动日志出现 `[field-atlas] plugin loaded: seven tools + interactive workbench` 即加载成功；0.2.x 的 Web UI 需要启动时打印的 `?token=` 参数（不带 token 返回 401，带 token 返回 200，已实测）。

没有 pnpm 且只需旧版开发覆盖层时，用 `plugin\install.ps1 -Overlay` 生成 patch，再执行 `dsh --patch "<DSH_HOME>\profiles\web\field-atlas.patch.yml" --profile web`。默认 `install.ps1` 是正式 bundle 安装，不会静默退回到插件列表不可见的 overlay。

不启动 DSH 也能核对同一条代码路径：

```powershell
node plugin/scripts/smoke.ts
node plugin/scripts/atlas-cli.ts verify --atlas samples\gravitational-wave-denoising-sample --online
```

预期输出 `PASS — 16/16 checks`（`samples/expected-verify.txt` 为录制结果；不带 `--online` 为 15/15）。样例含 `cache/`，加 `--offline` 重建不需要网络。

## 本地库、综述与方向分析

- `atlas.db`：`node:sqlite` 直开（无 npm 依赖），papers / nodes / citations / signals / directions / paper_texts 六张表加 papers_fts 与 paper_texts_fts 两个 FTS5 索引，可用 `field_atlas_query` 或任意 SQLite 客户端查。每次 build 重写语料派生表，保留仍指向有效节点的方向分析与仍在语料中的正文——实测重建后 `directions.json` 哈希不变，旧正文行按语料裁剪。
- `fulltext.jsonl` 与 `paper_texts`：`field_atlas_fulltext` 抓取 arXiv HTML，清洗后保存 `cleaned_text`、`sections_json`、`html_sha1`/`text_sha1` 与 `status`；`ok/missing/error` 区分成功、无 HTML 与网络失败，重跑只补未成功项。70 篇 QG 语料实测 66 篇入库、3,530,126 字符、4 篇 HTTP 404、0 错误。
- `review.md`：领域地图 + 逐方向小节。每节先给「数据观察」（篇数、增长、被引中位数、上升词、边界信号，全部由代码算出），再给「Open problems」「思考」「与其它领域的交叉」（由 `field_atlas_directions` 写入，按条标 `grounded` / `tentative`）。两个真实语料的 18/18 与 20/20 个细分方向已写满，样例 4/4。
- 三者同步：build 时写库并渲染综述草稿，label 时随标注更新，directions 写入后立即重渲染；`verify` 用 `db-counts`（行数与 `tree.json`/`corpus.jsonl` 对账）与 `review-present` 检查这条链路。

## 交互工作台

**生成与查看已在同一工作台整合**：点击首页或顶部「生成图谱」，填写方向、概念组、时间窗、输出目录等参数，查看阶段进度与耗时，可取消；完成后自动打开生成结果。0.8.0 默认勾选“自动撰写节点名称与概述”和“同时撰写每个叶子方向的分析”，一次调用当前默认模型完成两步，并分别保存 `llm-labels.jsonl` 与 `llm-directions.jsonl`。标注遇到截断会自动二分重试，根概述会检查一级分支覆盖；方向分析逐叶落盘、失败可续跑。0.9.0 增加可选的“抓取代表论文的 arXiv HTML 正文”，默认关闭，勾选后增加“正文抓取与入库”阶段。0.10.0 把七个工具收进图谱、标注、方向、正文、查询、核对六个工作区：标注与方向可直接编辑保存，正文可选择范围/上限/重抓/离线并后台运行，查询是只读 SQL 控制台，核对显示逐项结果，右侧“检查报告”调用 `field_atlas_inspect`。真实 `deepseek-flash` 回归完成 5/5 标注与 4/4 方向分析，DSH headless 0.8.0 回归完成 `inspect → directions → verify`，0.9.0 headless 回归完成 `field_atlas_fulltext` 的离线缓存重写，0.10.0 在真实桌面页面完成六工作区与 headless `field_atlas_query` 回归。也可以打开已有 `atlasDir`。每个图谱目录另含数据与代码全内嵌的 `workbench.html`，用于离线查看。左侧搜索细分方向，中央树支持缩放、拖拽、折叠与点选，右侧联动概述、open problems、跨领域交叉和论文，可导出 SVG/PNG。真实 Edge 回归覆盖点选、折叠/展开、缩放、搜索与两种导出；真实 Web 和桌面端均完成图形表单生成与自动载入。详见包内 `artifacts/verification-dsh-0.2.2.md`。

## 性能与 0.2.2 契约

按 0.2.x 的 `ToolDefinition` 注册七个工具：`timeoutMs` 声明预算，`execute(args, exec)` 把 `exec.signal` 传进 HTTP 层（取消后不再重试），`presentCall`/`presentResult` 给 UI 工具卡标题，`isConcurrencySafe` 只对 `inspect`/`verify`/`query` 标真；`build`/`label`/`directions`/`fulltext` 写盘，均为假。

网络层改为按主机预留请求起点 + 全局在途上限：INSPIRE 批次并发（450 ms 间隔、上限 6），arXiv 保持 3.2 s 礼貌间隔。同一查询 500 篇：**54.3 s → 35.2 s**（INSPIRE 富化 39.4 s → 15.4 s），200 篇 38.0 s → 11.9 s；两次运行的 `corpus.jsonl` 与 `tree.json` 哈希一致，说明加速不改变结果。详见 `README.md` 第七节与包内 `artifacts/verification-dsh-0.2.2.md`。

## 这次实际做了什么

- 语料 A：机器学习 × 引力波，2018–2025，513 篇 → 7 个一级方向、25 个节点、18 个叶子；INSPIRE 覆盖 502/513、3627 条语料内引用边；`atlas.db` 同规模入库；`review.md` 42 KB，18/18 方向写满；`verify` 15/15 通过。
- 语料 B：LLM agents for scientific discovery，2023–2025，455 篇 → 27 个节点、20 个叶子；INSPIRE 仅 14/455，插件据此**关闭**引用层，不输出边界信号（这是被验证过的失败模式处理，而不是漏做）；20/20 方向写满；`verify` 15/15。
- 备忘：`artifacts/machine-learning-for-gravitational-waves/survey.md`。其中三条"边界信号"经核对后判为不可信（混合簇的通用词导致质心接近），一条判为可信——工具给候选、人做判断的分工是可查的。
- 正文：70 篇 QG 语料上 `field_atlas_fulltext --scope all` 得到 66/70 篇可用 HTML、3,530,126 字符；4 篇 HTTP 404 记为 `missing`，0 错误。`paper_texts_fts MATCH 'quantum'` 命中 50 篇，`'gravitational'` 命中 66 篇；续跑 0 attempted / 70 skipped。详见 `bohrium/v080-real-model/atlas/fulltext.jsonl` 与验证记录。

## 需要如实说明的边界

模型驱动的工具调用已在 headless profile 跑通：插件按 bundle 装入，模型自己调用 `field_atlas_inspect`、`field_atlas_verify` 与 `field_atlas_build`，返回只可能来自工具的数字（31 篇 / deep·learning·waveform / 11/11 / 70 篇 5 节点与分段耗时）。0.8.0 又完成一次 headless 回归：模型调用 `inspect → directions → verify`，写入 n001/n002 两个叶子并通过 15/15。0.9.0 headless 回归只调用 `field_atlas_fulltext`，以 `offline=true, refresh=true, limit=1` 从既有缓存重写 1 篇正文，返回 `1 attempted, 0 skipped, 0 errors`。`DEEPSEEK_API_KEY` 由使用者在会话中提供，未写入仓库、缓存或本提交包。原始记录见包内 `artifacts/verification-dsh-0.2.2.md`。

这两轮运行是本次会话中完成的真实使用，能证明插件在真实语料上跑通、产物可核对、结论可回溯；它不是长期课题使用的证据。要把"科研收益"做实，需要用使用者自己的方向再跑一次，并把据此做出的判断（例如因此排除或新增某个方向）留在 `survey.md` 里。

其余局限（词汇驱动的簇边界、质心余弦的假边界、INSPIRE 的学科偏置、≤3 年窗口的增长指标、LLM 标注需抽查）见 `README.md` 第九节。
