# Field Atlas（领域测绘工作台）｜作品提交

## 作品介绍

**作品名称：** Field Atlas（领域测绘工作台）

**一句话介绍：** 输入研究方向与时间窗，自动把 arXiv 文献组织成可复现、可查询、可逐篇核对的知识树，并把 arXiv HTML 正文清洗后写入本地数据库，在同一工作台中生成、查看和导出图谱、方向分析与全文检索。

**所属领域：** 科研工作流、文献计量与知识组织、DSH 插件

**作者：** 待填写

**作品版本：** 0.10.0

**作品链接：** https://github.com/XwDun/field-atlas （tag `v0.10.0`）；Playground 提交编号为 `141915`（0.8.0 轮次）。

**交付物：** 可安装的 DSH 插件、配套 Skill、70 篇离线样例、三组真实语料的完整产物、验证记录与交互工作台。完整提交包为 `field-atlas-0.10.0.zip`。

> 证据口径：下文区分真实在线/离线运行、真实 DSH 桌面与 headless 测试、真实模型直连回归与假模型回归。已用 QG 同任务完成基础 Agent 与 Field Atlas 的 DSH 对照。0.7.0 在 `formalized quantum gravity` 上完成真实模型标注、11/11 叶子方向分析及在线核对；0.8.0 针对测试中暴露的截断丢批、根概述漏分支、方向分析需另步调用等问题做了易用性改造，并用真实 `deepseek-flash` 与 DSH headless 0.8.0 回归；对照中模型步骤由 38 步降为 33 步，减少 13.2%。0.9.0 增加 arXiv HTML 正文抓取、清洗与 SQLite/FTS 入库，并在 70 篇 QG 语料上完成 66/70 篇正文入库的真实回归。0.10.0 把七个工具收进同一工作台的六个工作区，并用真实安装的 DSH 桌面和 headless profile 完成界面与工具回归。

# 第一部分｜Must Have（必须提供）

## 一、好任务

### 1.1 解决什么问题？

本作品面向进入新研究方向、准备综述或寻找候选选题的研究者，解决的是**检索之后的领域结构化问题**。

关键词检索可以返回论文列表，但数百篇标题和摘要并不能直接回答：这个领域由哪些子方向组成，各方向的文献体量与近年变化如何，节点结论对应哪些论文，哪些看似相邻的方向缺少实际联系。常见流程是检索、排序、逐篇浏览、手工记笔记，再凭经验归纳章节。这一流程有三个具体困难：

- **结构难以核对。** 综述小节通常先由经验确定，再补入论文；小节为何这样划分、每篇论文归属于何处，缺少稳定的数据对象。
- **覆盖与比较容易受阅读顺序影响。** 只读高被引或前几页结果，难以同时观察新方向、小方向和边缘方向，也缺少统一的体量、时间及引用指标。
- **模型生成内容难以逐句回查。** 如果直接要求模型概括大批量摘要，得到的叙述与具体论文、聚类成员和统计值之间没有天然的一一对应关系。

Field Atlas 将这一过程拆成可分别检查的步骤：检索与聚类由固定代码完成，模型负责节点命名和研究判断，原始响应、论文归属、指标和分析全部落盘。研究者可先检查结构，再决定是否接受模型写出的名称、open problems 或跨领域假设。

### 1.2 具体任务是什么？

#### Task 1：构建“机器学习 × 引力波”的可核对领域地图

- **任务目标：** 从真实 arXiv 语料形成层次结构，识别细分方向及其证据，生成可查询数据库、综述和交互图谱，并对自动给出的边界信号进行人工复核。
- **输入材料：** arXiv 2018-01-01 至 2025-12-31 的论文元数据与摘要；INSPIRE-HEP 引用记录；无需本地论文文件。
- **实际调用方式：**

```text
用 field_atlas_build 建一个方向的知识树：
field="Machine learning for gravitational waves",
concepts=[
  "gravitational wave|gravitational-wave",
  "machine learning|deep learning|neural network"
],
from=2018-01-01,
to=2025-12-31,
outDir=<绝对输出目录>,
maxPapers=520。

检查返回的叶子方向，用 field_atlas_inspect 阅读关键节点的代表论文；
用 field_atlas_label 为全部节点命名；
用 field_atlas_directions 为每个叶子方向写 open problems、思考与跨领域交叉；
需要正文时用 field_atlas_fulltext 抓取 arXiv HTML 并写入 atlas.db（scope=representatives 或 all）；
最后执行 field_atlas_verify(online=true)。
如据此提出选题，另写 survey.md，区分工具观察、研究者推断与否证条件。
```

- **预期结果与验收标准：** 每篇论文恰好属于一个叶子；节点规模与成员集合一致；代表论文来自本节点；数据库与 `tree.json`、`corpus.jsonl` 对账一致；wiki 内部链接无断链；方向分析覆盖全部叶子；交互树可读、可搜索、可导出。语义层面的节点名称和边界信号还需阅读代表论文抽查，不能仅凭程序检查判为正确。

#### Task 2：检验跨领域迁移及引用数据不足时的行为

- **任务目标：** 对 “LLM agents for scientific discovery” 执行同一流程，检验插件能否处理非高能物理语料，以及 INSPIRE 覆盖不足时是否会制造虚假的引用结论。
- **实际参数：** `concepts=["large language model|LLM", "scientific discovery|scientific research"]`，时间窗为 2023-01-01 至 2025-12-31，`maxPapers=470`。
- **验收标准：** 仍能生成完整知识结构；当引用覆盖不足时明确关闭引用层，不输出“主题相邻但引用稀少”的边界信号；其余结构、数据库、综述与图谱检查继续执行。

#### Task 3：完成“formalized quantum gravity”的真实模型标注与方向分析

- **任务目标：** 用 0.7.0 提交版的真实桌面默认模型自动生成全部节点名称与概述，再通过 headless DSH 命令行为全部叶子生成 open problems、研究思考和跨领域连接；验证标注与方向覆盖、模型日志、结构一致性及 arXiv 在线回查。该任务是 0.8.0 易用性改造的基线。
- **输入材料与参数：** `field="formalized quantum gravity"`；`concepts=["quantum gravity", "formalization|formalisation|formalized|formalised|formal verification|proof assistant|automated theorem proving|Lean|Coq|Isabelle"]`；最终保留图谱的时间窗为 2021-01-01 至 2026-12-08，`maxPapers=300`，随机种子为 `20261203`。首次在线检索后，使用同一缓存离线重建并重试自动标注；方向分析直接读取已完成的 `atlasDir`，不重新构建。
- **方向分析调用：** 模型先逐个调用 `field_atlas_inspect` 读取 11 个叶子的代表论文，再分三批调用 `field_atlas_directions`。每个叶子写 3 项可判定的 open problems、2–4 句 `angles` 和至少 1 项带语料内 arXiv 证据的 `crossDomain`；直接证据标为 `grounded`，外推标为 `tentative`。
- **验收标准：** 根节点与所有非根节点均有非空名称和概述；11/11 叶子均有方向分析，且论文成员与树结构不变；模型路由与标注原始响应写入 `llm-labels.jsonl`，工具调用事件写入 `dsh-directions-qg-trace.jsonl`；离线 15 项和在线 16 项核对通过；另由人抽查根节点概述是否覆盖全部一级分支。
- **范围限定：** 这里的 `formalized` 检索覆盖数学形式体系及相关术语，并不限定为 Lean/Coq/Isabelle 中已机器检验的量子引力形式化，不能将整组语料解释为证明助手语料；open problems 是基于摘要的模型研究判断，不是已证明的科学结论。

三组任务的真实结果见第 3.1 节。

## 二、好作品

### 2.1 实际做出了什么？

Field Atlas 不是单独提示词，而是一个可安装的 DSH 研究插件，配有使用流程 Skill、图形工作台和可离线复核的实际产物。

#### Skill 与资源

作品只调用随包编写的 **`field-atlas`** Skill，不依赖外部第三方 Skill。入口为 `skill/field-atlas/SKILL.md`，规定概念拆分、建图、代表论文检查、标注、方向分析、正文抓取、在线核对与研究备忘的顺序。该 Skill 没有独立 `resources/` 或 `references/` 目录；其实际计算资源是同包 `plugin/` 下的七个工具及编译后的 `lib/`，示例与核对资源位于 `samples/`。因此不存在未说明的外部资源路径或隐藏下载步骤。

#### 七个工具

| 工具 | 实际功能 |
| --- | --- |
| `field_atlas_build` | arXiv 概念组检索、INSPIRE 引用增强、TF-IDF 与球面 k-means 层次聚类、结构分析，并同步生成 SQLite、综述、wiki 和交互图谱 |
| `field_atlas_label` | 写入节点名称、概述与注意事项，重渲染相关产物，不改变论文归属和树结构 |
| `field_atlas_directions` | 为叶子方向写入 open problems、研究思考与跨领域交叉，并标注判断把握程度 |
| `field_atlas_fulltext` | 抓取 arXiv HTML，清洗正文与章节，写入 `paper_texts` 与 `paper_texts_fts`；区分 `ok/missing/error`，可续跑与重抓 |
| `field_atlas_query` | 对 `atlas.db` 执行只读 SQL，支持论文、节点、引用、信号、方向、正文和全文索引查询 |
| `field_atlas_inspect` | 查看节点关键词及权重、代表论文摘要、上升词、结构信号和已写分析 |
| `field_atlas_verify` | 执行 15 项离线一致性与溯源检查；在线模式增加 arXiv 标题回查，共 16 项 |

#### 一体化工作台

DSH 左侧提供 **Field Atlas 科研工作台**。用户可在同一主面板填写研究方向、概念组、时间窗、输出目录、分类、论文上限和随机种子，查看构建进度或取消任务，完成后自动打开新图谱；也可直接打开已有图谱。中央树支持缩放、拖拽、折叠和搜索，右栏联动显示概述、open problems、交叉分析与论文，支持 SVG/PNG 导出。每个图谱另有单文件 `workbench.html`，无需 DSH 即可离线查看。

0.8.0 把模型步骤收进同一次生成：默认勾选“生成后自动撰写节点名称与概述”和“同时撰写每个叶子方向的分析”。标注按 4 个节点一批、上限 6144 token，遇到 `max-tokens` 自动二分重试，单节点再提高到 8192；根节点最后生成，提示词列出全部一级分支，生成后再做覆盖检查并自动补齐。方向分析逐叶子调用模型，写完即落盘；失败的叶子记录后继续，重新运行只补缺失项。模型路由、提示词、输入、原始响应与拆分/失败记录分别保存为 `llm-labels.jsonl`、`llm-directions.jsonl`。任一模型步骤失败都不会删除图谱、wiki 或数据观察，状态栏给出缺失项与重试建议。

0.9.0 在工作台增加可选的“生成后抓取代表论文的 arXiv HTML 正文”，默认关闭；勾选后同一任务在方向分析之后增加“正文抓取与入库”阶段，按每节点最多 3 篇抓取，写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`。正文抓取按 arXiv 的 3.2 s/请求串行，代表论文约 2–4 分钟；全部论文用 `field_atlas_fulltext` 的 `scope: "all"` 或 CLI `fulltext --scope all`。缺 HTML 的论文记 `status=missing`，不中断任务；已有 `ok` 的论文重跑时跳过。

0.10.0 把七个工具收进图谱、标注、方向、正文、查询、核对六个工作区，不再要求研究者在工具调用与命令行之间切换。标注工作区按节点修改名称、概述和注意事项，保存时合并现有 `labels.json`，不会只改一个节点就覆盖其它标注；方向工作区逐叶子编辑 open problems、判断、置信度和可增删的跨领域证据行；正文工作区展示 `ok/missing/error` 与逐篇字符数，可选择代表/全部范围、上限、重抓、离线缓存，并在后台启动或取消；查询工作区是只读 SQL 控制台，内置四个示例；核对工作区显示逐项通过/失败与原始报告；右侧“检查报告”调用 `field_atlas_inspect` 展示节点证据。离线 `workbench.html` 保持只读，非图谱工作区会提示需在 DSH 中使用。

![0.10.0 安装后的图谱工作区：顶部六个工作区、交互树与节点检查报告入口](C:/Users/phrixa/Desktop/第四期/科研-2/submission/stage/desktop-v010-atlas.png)

![标注工作区：节点列表与名称/概述/注意事项编辑器](C:/Users/phrixa/Desktop/第四期/科研-2/submission/stage/desktop-v010-label.png)

![正文工作区：正文统计、抓取范围与逐篇状态](C:/Users/phrixa/Desktop/第四期/科研-2/submission/stage/desktop-v010-fulltext.png)

![查询工作区：只读 SQL 控制台与结果表](C:/Users/phrixa/Desktop/第四期/科研-2/submission/stage/desktop-v010-query.png)

#### 运行环境与安装

本机验证环境为 **DSH 0.2.2-rc.5、Node v24.19.0、Windows 11**。插件运行时无 npm 依赖，交付包已包含编译后的 `lib/` JavaScript，安装者无需执行 TypeScript 构建。在线检索需要访问 `export.arxiv.org` 与 `inspirehep.net`；正文抓取另需 `arxiv.org/html`；离线重建使用随图谱保存的 `cache/`。只有自动标注和模型生成方向分析需要 DSH 中已配置的模型，插件不另存 API key。

桌面端在 **插件 → 添加插件 → 安装第三方插件** 中选择交付包的 `plugin/` 目录并启用。命令行或 Web profile 可执行：

```powershell
dsh plugin --profile web add "<交付包绝对路径>\plugin"
dsh --profile web
```

启动日志出现 `[field-atlas] plugin loaded: seven tools + interactive workbench` 即表示加载成功。完整安装、配置与使用说明见交付包 `README.md` 和 `plugin/README.md`。

### 2.2 有什么好方法？

**结构计算与语言判断分离。** 论文按 arXiv id 排序后向量化，聚类使用固定随机种子和两种初始化取最优。检索、聚类、统计、引用图和数据库同步由代码执行；模型只处理节点命名、概述和研究判断。自动标注通过既有 `applyLabels` 写入，禁止重排论文成员或子节点。这样，语言内容可以更新，而结构能够单独复现和验证。

**将“可回查”落实为文件与数据库约束。** 每个节点保存成员论文、关键词及 c-TF-IDF 权重、年度分布、上升词和按质心距离选出的代表论文；每篇论文有独立证据页及 arXiv/DOI/INSPIRE 链接。`atlas.db` 与 JSON 对账，`review.md` 由同一份树数据和方向分析生成，避免综述数字与查询结果各自维护。

**让数据不足成为显式状态。** 引用层只有在 INSPIRE 覆盖率不低于 25% 且语料内引用边不少于 30 条时启用。否则产物写明引用层不可用，不生成引用边界信号。这一行为在真实的 LLM agents 语料中触发，而不是只存在于异常处理代码中。

**长任务遵守宿主契约并保留失败产物。** 七个工具声明输出 schema、超时、presenter 和并发安全性；`exec.signal` 传入请求、重试和排队过程，只读工具与写盘工具分别声明并发属性。工作台任务具有单写入者互斥和协作式取消。自动标注或正文抓取失败时仍返回已完成图谱及警告，避免把已经完成的抓取和聚类结果一并丢弃。

**模型步骤按可恢复单元切分。** 0.7.0 的固定 8 节点、4096 token 批量在真实输出上截断，整批被完整性校验拒绝。0.8.0 改为 4 节点、6144 token，截断时二分重试，单节点再提高上限；重复或多余的节点条目被忽略而不是判整批失败。方向分析进一步改为每叶子一次请求、写完即写库，失败叶子记录后继续，重跑只补缺失项。代价是请求数增加、串行耗时变长，换来的是不再因一次截断或一个叶子失败而丢弃整轮工作。根概述另做一级分支覆盖检查：生成时把分支名称放进提示词，生成后按真实树检查，缺项先重写、仍缺则用确定性句子补齐。

**正文以“原始页—清洗文本—数据库”三段留痕。** 正文抓取走与元数据相同的缓存和限速层：`arxiv.org/html/<id>v<version>` 先试版本页，404 再退回不带版本号的页面；每篇 3.2 s 请求起点，单篇失败不影响后续。清洗器不依赖 DOM 库：去除脚本、样式、导航与标签，保留段落和标题边界，公式优先取 MathML 的 `alttext`，实体统一解码；`paper_texts` 保存 `cleaned_text`、`sections_json`、`html_sha1` 与 `text_sha1`，`paper_texts_fts` 保存可检索正文。`status=missing` 明确表示 arXiv 没有 HTML，而不是正文为空；`syncAtlas` 只删除已不在语料中的旧行，重建图谱不会丢掉已抓正文。

**以真实安装路径验证交付，而不只验证源码。** 桌面端正式安装、插件列表可见、左侧入口、图形表单生成和结果自动打开均在真实 DSH 中执行。Edge 交互回归另外覆盖点选、折叠/展开、缩放、搜索和导出。

## 三、好效果

### 3.1 效果怎么样？

#### 真实任务产物

| 语料 | 实际规模与结构 | 引用增强 | 方向分析 | 离线核对 |
| --- | --- | --- | --- | --- |
| 机器学习 × 引力波，2018–2025 | 513 篇；7 个一级方向、25 个节点、18 个叶子 | INSPIRE 匹配 502/513；3627 条语料内引用边 | 18/18 个叶子已写入 open problems、思考与交叉 | 15/15 通过 |
| LLM agents for scientific discovery，2023–2025 | 455 篇；27 个节点、20 个叶子 | 仅匹配 14/455，10 条语料内边；引用层自动关闭 | 20/20 个叶子已写入 | 15/15 通过 |
| formalized quantum gravity，2021–2026 | 286 篇；3 个一级分支、15 个节点、11 个叶子 | INSPIRE 匹配 285/286；121 条语料内引用边 | 11/11 叶子已写入，共 33 项 open problems；14/14 非根节点及根节点已标注 | 15/15 通过；在线回查 16/16 通过 |
| 引力波去噪样例，2020–2022 | 70 篇；5 个节点、4 个叶子 | 70/70；130 条边 | 4/4 个叶子已写入 | 15/15 通过；在线回查 16/16 通过 |

这些结果对应完整的 `corpus.jsonl`、`tree.json`、`graph.json`、`atlas.db`、`review.md`、`workbench.html`、wiki、缓存和运行日志，而非只有界面截图。引力波语料的 `review.md` 为约 42 KB、516 行，逐方向列出数据观察、代表论文和模型判断；`survey.md` 另保存研究者对结构信号的复核与候选选题。

#### 模型、原始产物与成本记录

| 任务 | 方式、模型及档位 | 完成情况 | 原始产物 | 耗时与 Token |
| --- | --- | --- | --- | --- |
| 机器学习 × 引力波 | Field Atlas 真实工具流程；历史标注模型与档位未完整记录 | 513 篇、25 节点、18/18 方向分析，人工复核 4 条边界信号 | [综述](C:/Users/phrixa/Desktop/第四期/科研-2/artifacts/machine-learning-for-gravitational-waves/review.md)、[研究备忘](C:/Users/phrixa/Desktop/第四期/科研-2/artifacts/machine-learning-for-gravitational-waves/survey.md) | 完整任务未单独计时；500 篇同查询网络 A/B 为 54.3 s → 35.2 s；Token 未统计 |
| LLM agents | Field Atlas 真实工具流程；模型与档位未完整记录 | 455 篇、27 节点、20/20 方向分析；引用层按阈值关闭 | [综述](C:/Users/phrixa/Desktop/第四期/科研-2/artifacts/llm-agents-for-scientific-discovery/review.md) | 未单独计时；Token 未统计 |
| QG 节点标注 | DSH 桌面 `deepseek-official/deepseek-flash` | 15/15 节点有名称与概述；首轮截断，离线重试成功 | [labels.json](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/formalized-quantum-gravity/labels.json)、[成功模型日志](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/formalized-quantum-gravity/llm-labels.jsonl) | 离线重跑含标注约 36.4 s；节点标注 Token 未单独统计 |
| QG 方向分析 | headless DSH 默认模型；trace 未记录具体模型名，未人工指定档位 | 11/11 叶子、33 项 open problems，6 个 `grounded`、5 个 `tentative` | [directions.json](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/formalized-quantum-gravity/directions.json)、[CLI trace](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/formalized-quantum-gravity/dsh-directions-qg-trace.jsonl) | 未单独墙钟计时；12 个 `step_end` 事件求和为 output 21,397 tokens、total 330,803 tokens，其中 cacheRead 290,560；该 total 含缓存读取，不是无缓存 Token 数 |
| QG 同任务对照：基础 Agent | 与插件组相同的 headless DSH 默认模型配置；不加载 Field Atlas；`workspace-write` | 11/11 叶子、33 项 open problems、33 项跨领域连接、31 篇去重证据论文 | [directions.json](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/qg-ab/base-agent/formalized-quantum-gravity/directions.json)、[DSH trace](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/qg-ab/base-agent/dsh-trace.jsonl) | 288.4 s、38 步；output 50,866 tokens；total 2,827,569（含 cacheRead 2,706,816） |
| QG 同任务对照：Field Atlas | 相同默认模型与权限；加载 Field Atlas 0.7.0 | 11/11 叶子、33 项 open problems、34 项跨领域连接、32 篇去重证据论文；模型步骤少 5 步；同步 SQLite/工作台并完成 16/16 核对 | [directions.json](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/qg-ab/field-atlas/formalized-quantum-gravity/directions.json)、[DSH trace](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/qg-ab/field-atlas/dsh-trace.jsonl) | 306.6 s、33 步；output 63,690 tokens；total 2,829,172（含 cacheRead 2,678,912） |

#### 同任务 DSH 基础 Agent 对照

正式对照从两份独立 QG 图谱开始，二者均有 286 篇论文、15 个节点、11 个叶子和节点标注，初始 open problems 均为 0；`tree.json` 与 `corpus.jsonl` 的 SHA-256 完全一致。两组使用相同默认模型配置、核心任务文本、输出 schema 和 `workspace-write` 权限，唯一条件差异是 Field Atlas 插件是否可用。共同指令规定：有专用工具时调用 `field_atlas_inspect`、`field_atlas_directions`、`field_atlas_verify`，否则以通用工具完成等价输出。

| 指标 | 基础 Agent | Field Atlas | 对照结果 |
| --- | ---: | ---: | --- |
| 模型步骤 | 38 | 33 | **减少 5 步，下降 13.2%** |
| 叶子方向覆盖 | 11/11 | 11/11 | 均完整覆盖 |
| open problems | 33 | 33 | 均为每叶 3 项 |
| 跨领域连接 | 33 | 34 | Field Atlas 多 1 项 |
| 去重证据论文 | 31 | 32 | Field Atlas 多 1 篇 |
| SQLite 与工作台同步 | 未同步 | 已同步 | 插件组直接形成一致的可查询、可浏览产物 |
| 专用在线核对 | 无专用调用 | **16/16 PASS** | 完成结构、数据库、链接与 arXiv 回查 |
| 外部 schema 与证据编号检查 | 全部通过 | 全部通过 | 两组均无结构错误或越界证据 id |

Field Atlas 实际进行了 12 次 `field_atlas_inspect`、7 次 `field_atlas_query`、1 次 `field_atlas_directions` 和 1 次 `field_atlas_verify`。这组结果支持的优势是：**在保持 11/11 覆盖和完整证据编号的同时，减少模型步骤，并把语言判断直接同步为数据库、综述、工作台和在线核对结果。** 完整计时、Token、工具调用与外部检查保存在 `qg-ab/external-evaluation-summary.json`；两组原始 DSH 轨迹均可逐事件复核。

#### 自动信号经过人工复核后的实际变化

引力波任务给出四条“主题相邻但引用稀少”的候选边界。阅读代表论文后，其中三条被判为不可信：它们都涉及一个内部异质的“数值相对论与模拟设计”簇，质心接近主要来自 `model`、`physics`、`data` 等通用词。第四条“连续引力波与匹配滤波 ↔ 强透镜信号识别”被保留为待检验候选，而不是直接写成研究结论。

这一结果说明工作台的实际作用不仅是自动生成文字，还能让研究者发现聚类与结构指标的失效位置。备忘进一步形成三个候选研究假设，每条均给出可检验的第一步和否证条件；这些是候选方案，不是已经完成的科学发现。

#### 同查询网络调度 A/B

以下对照使用相同查询、同一台机器、无缓存的 500 篇任务，比较串行等待与按主机预留请求起点、限制在途并发两种实现。它不是基础 Agent 对照。

| 指标 | 调整前 | 调整后 |
| --- | ---: | ---: |
| 总耗时 | 54.3 s | 35.2 s |
| INSPIRE 富化 | 39.4 s | 15.4 s |
| 聚类、分析与渲染 | 1.8 s | 1.5 s |

另一次 200 篇在线任务由 38.0 s 降至 11.9 s。A/B 两次运行的 `corpus.jsonl` 与 `tree.json` SHA-256 分别一致，说明该次提速没有改变语料和聚类结果。arXiv 仍保持 3.2 s 请求起点间隔，没有以违反服务礼貌要求换取速度。

#### DSH 与界面验证

- **真实模型驱动工具调用：** headless profile 中，模型实际调用 `field_atlas_inspect`、`field_atlas_verify` 和 `field_atlas_build`，返回了工具才能提供的节点篇数、关键词、核对结果与分段耗时。
- **真实桌面安装：** 0.5.1 已验证插件列表可见、组件运行、左侧主工作台打开及 70 篇样例加载。
- **生成查看一体化：** 0.6.0 在真实 Web 与桌面端分别通过图形表单离线生成 70 篇、5 节点图谱并自动打开，生成文件实际存在，无浏览器异常。
- **0.7.0：** 自动标注先通过假模型回归，验证结构保持、日志、失败保留、任务互斥与取消。随后在 `formalized quantum gravity` 上完成真实桌面模型标注，15 个节点均有名称与概述；再用 headless DSH 命令行生成 11/11 叶子的方向分析。离线与在线核对分别为 15/15、16/16。首轮真实标注的 `max-tokens` 失败及语义抽查遗漏见下节。
- **0.8.0：** 真实 `deepseek-flash` 直连回归完成 5/5 标注与 4/4 方向分析，根概述覆盖 4/4 一级分支，15/15 核对通过；安装 0.8.0 的 headless profile 完成 `inspect → directions → verify` 工具链回归，写入 2 个叶子并通过 15/15。假模型回归覆盖截断拆分、重复条目、根概述覆盖、旧 wiki 清理、逐叶子续跑与一键任务编排。

![0.6.0 桌面端生成完成后自动打开新图谱](C:/Users/phrixa/Desktop/第四期/科研-2/submission/stage/desktop-integrated-build.png)

#### formalized quantum gravity：真实模型标注与方向分析（2026-12-08）

本次最终保留的图谱包含 **286 篇论文、15 个节点、11 个叶子和 3 个一级分支**。INSPIRE 匹配 285/286，形成 121 条语料内引用边；数据库记录同为 286 篇、15 节点和 121 条边。真实模型路由为 `deepseek-official/deepseek-flash`，两批调用的 `maxTokens=4096`，成功日志保存在 `llm-labels.jsonl`。离线重建并完成两批标注实测约 36.4 秒。

首轮真实桌面调用中，第一批模型响应完整，第二批以 `max-tokens` 结束。由于完整性校验拒绝接受不完整输出，图谱保持 0/14 标注而未部分写入，界面显示“图谱已保留，可稍后重试”。首轮请求与响应另存为 `llm-labels.failed-max-tokens.jsonl`；使用同一缓存离线重试后，两批均正常结束，才统一写入 15 份标注。该过程同时验证了失败保留机制和真实模型输出长度的实际限制。

最终核对结果：

```text
PASS — 15/15 checks
ok labels: 14/14 nodes labelled by the LLM
ok db-directions: 11/11 leaf directions carry open problems
ok db-counts: papers 286/286, nodes 15/15, citations 121, papers without a leaf 0
ok wiki-links: 2216 internal links, 0 broken

PASS — 16/16 checks
ok arxiv-recheck: 6/6 sampled titles match the live arXiv API
```

INSPIRE 标题核对为 280/285 达到阈值，另列出 4 篇 `retitled`；在线回查抽样 6/6 一致。

**为什么会一度显示 0/11，以及如何在现有框架下生成。** 前一轮只执行了节点标注，自动标注复选框不会调用方向分析工具，因此当时 `directions.json` 为空是任务阶段未执行，不是框架不能生成。本轮通过 DSH 命令行显式调用 `field_atlas_inspect` 和 `field_atlas_directions`，无需修改插件、聚类或论文成员：

```powershell
dsh headless --json --permission-mode workspace-write --add-dir "<项目目录>" --approval-policy never -
```

任务文本通过标准输入传入，固定 `atlasDir` 为现有 QG 图谱，并要求先读代表论文、分三批写入、禁止重建。最终 11/11 叶子均有 3 项 open problems，共 33 项；每个叶子另有 `angles` 和 1–2 项 `crossDomain`。`grounded` 为 n002、n003、n004、n006、n010、n013，其余 5 个叶子为 `tentative`。工具重新生成了 `review.md` 和 `workbench.html`，SQLite 的 `directions` 表与 JSON 覆盖一致。

**具体例子：n013「量子参考系与相对概率」。** 以下内容来自 DSH 实际写入的 `directions.json`，是候选研究问题而非已证实结论：

1. Page-Wootters 形式下由时钟条件概率定义的“相对概率”，是否在不同时钟选择之间通过某个显式变换相联系而不是仅仅依赖时钟：判定条件是证明任意两个时钟给出的条件概率满足一个封闭的变换公式，或构造出反例说明其不等价。
2. perspective-neutral 框架对非紧、非幺模群的推广能否覆盖 GFT 与引力系统的实际约束代数：需要在该群上构造量子坐标变换并验证内积与约束面不变性，若推广失败则说明该框架的适用范围比声称的窄。
3. 相对态表述与标准量子力学是否存在可观测差异：判定条件是设计一个含量子参考系纠缠的干涉或测量方案，计算其统计量并与绝对参考系预言比较，若差异不可观测则相对性只是表述选择。

模型给出的研究思考是：该节点把“概率相对于什么”作为核心问题，Page-Wootters 与 perspective-neutral 两种形式化是主要工具；代表工作从一般幺模李群、相对态和 GFT 关系动力学三个层次切入。跨领域连接一项指向 **quantum foundations / relational quantum mechanics**，证据为 arXiv:2110.13824、2510.17513；另一项指向 **group field theory cosmology**，以 arXiv:2407.03432 说明 Page-Wootters 关系动力学在 GFT 时间定义中的作用。该节点标为 `grounded`，但三个问题本身仍待定理、反例或实验判定。

另一例是 n004「非交换几何量子引力模型」：模型提出检验量子黎曼几何中的动力学质量能否导出广义相对论的连续极限，要求构造一族有限离散空间并证明谱维数与曲率收敛到光滑流形，若不收敛则该构造不构成相应引力候选。其跨领域证据连接粒子天体物理 arXiv:2407.02023，用宇宙线与伽马暴传播约束色散修正。该条同样只是基于代表摘要形成的研究假设。

语义抽查发现：根节点实际包含“量子引力形式体系”“黑洞视界与量子修正”“量子引力时间与关系动力学”三个一级分支，但模型根概述只写了前两个，遗漏第三个。`labels.json` 保留该原始输出，未为美化结果而人工改写。该遗漏是 0.8.0 增加根概述覆盖检查的直接依据，历史产物不改写。

#### 0.8.0 易用性回归（2026-12-10）

针对 0.7.0 实测暴露的四个问题——固定 8 节点批量在 `max-tokens` 时整批丢弃、根概述漏一级分支、方向分析必须另起一步调用、在线核对会改写缓存——0.8.0 分别改为自适应批量与二分重试、根概述覆盖检查、工作台一键方向分析、只读在线核对；同时修正空方向误计覆盖、重建残留旧 wiki 页两处一致性问题。

**真实模型直连回归。** 用 `deepseek-official/deepseek-flash` 的流式 Chat Completions 适配器调用与插件相同的 `generateAtlasLabels` / `generateAtlasDirections`，在 70 篇引力波去噪样例上执行：

- 标注：5/5 节点完成，2 批，无截断拆分；根概述覆盖 4/4 个一级分支，无需修复。
- 方向分析：4/4 叶子完成，每叶 3 项 open problems，共 12 项；跨领域证据全部来自该叶子代表论文。
- 核对：15/15 通过，`db-directions` 为 4/4。
- 记录：`bohrium/v080-real-model/atlas/llm-labels.jsonl`、`llm-directions.jsonl`、`directions.json`、`review.md`。本次未单独记录墙钟与 Token。
- 该轮还实际遇到模型重复返回同一节点、并额外返回上下文节点标签。0.8.0 忽略重复与多余项，只要求每个输入节点至少出现一次；该行为已固化为假模型回归。

**DSH headless 0.8.0 工具回归。** 在安装 0.8.0 的 headless profile 中，模型按任务依次调用 `field_atlas_inspect`（n001、n002）、`field_atlas_directions`、`field_atlas_verify`，未读取或手改 JSON。工具返回 `directions written: 2, cleared: 0`，核对 15/15，`db-directions: 4/4`。轨迹与产物见 `bohrium/v080-headless/out.jsonl` 与 `bohrium/v080-headless/atlas/`。

**假模型回归。** `npm run smoke:label` 覆盖截断二分、重复/多余条目、根概述覆盖与旧 wiki 清理；`npm run smoke:directions` 覆盖逐叶子写入、越界证据过滤、续跑与覆盖统计；`npm run smoke:workbench` 覆盖一键标注 + 方向分析的任务编排、单任务互斥与取消。全部通过。真实模型直连测试与 DSH headless 测试都不能替代对具体学科内容的语义复核；它们证明流程、校验与落盘行为，不证明 open problems 本身为真。

#### 0.10.0 图形工作台回归（2026-12-10）

**真实安装与页面。** 0.10.0 同时安装到桌面 profile 与 headless profile，桌面应用重新启动后 `/field-atlas/` 返回 200。用 headless Chrome 打开桌面进程实际提供的 `/field-atlas/` 页面，在 1440×1000 视口完成六工作区回归：图谱页显示六个导航项；标注页保存 n000 的名称/概述并重新载入；方向页保存 n002 的 open problems、判断与跨领域行；正文页以“全部语料、上限 1、重抓”执行真实任务，返回 `1/1 篇尝试，1 篇可查询`；查询页执行带 `LIMIT 3` 的 SQL 并渲染 3 行；核对页离线通过 15/15；节点“检查报告”打开 `field_atlas_inspect` 报告。页面无脚本异常或非 favicon 的 HTTP 错误。截图见 `bohrium/v010-gui/`，提交包中对应 `submission/stage/desktop-v010-*.png`。

**安装后的 headless 工具。** 在 0.10.0 headless profile 中调用 `field_atlas_query` 查询 `paper_texts` 的 `ok` 数，返回 `66`；轨迹见 `bohrium/v010-headless/out.jsonl`。`npm run smoke:query` 另验证带 `LIMIT` 的 SQL、硬上限和写语句拒绝；该轮发现并修复了 0.9 控制台会把用户已有 `LIMIT` 重复追加、导致 `near "LIMIT": syntax error` 的问题。

**边界。** 这是一次真实安装后的界面回归，不是人类可用性研究；验证覆盖页面渲染、主要交互、真实写盘和数据库刷新，未覆盖所有浏览器缩放比例与键盘操作。离线 `workbench.html` 仍是只读查看器，标注、方向、正文、查询与核对需要 DSH 宿主提供路由和操作令牌。

#### 0.9.0 正文抓取与入库回归（2026-12-10）

**真实 arXiv HTML。** 对 `bohrium/v080-real-model/atlas`（70 篇、5 节点、4 个叶子）执行 `field_atlas_fulltext --scope all --refresh`。70 篇中 **66 篇**返回可用 HTML，清洗后共 **3,530,126 字符**；4 篇返回 HTTP 404，记为 `status=missing`（`2005.04140`、`2007.05889`、`2101.00195`、`2107.03607`），其余 0 错误。先对 12 篇代表论文执行同一路径，得到 12/12 成功、510,760 字符，验证默认代表论文范围。逐篇状态、URL、字数与错误以追加方式写入 `bohrium/v080-real-model/atlas/fulltext.jsonl`（含 `run-start`/`run-end`），正文与 FTS 在 `atlas.db`。

**续跑与库内核对。** 不传 `refresh` 再次执行：`0 attempted, 70 skipped`，不重复请求 arXiv。库内 `paper_texts` 为 66 条 `ok` + 4 条 `missing`；`paper_texts_fts MATCH 'quantum'` 命中 50 篇、`'gravitational'` 命中 66 篇；`cleaned_text` 中未残留 `ltx_`、`<p>` 或 `&amp;`。章节清洗后多数论文的首节为 `1 Introduction` 或 `I Introduction`；个别论文正文使用行内小标题，章节粒度较粗，但全文与检索不受影响。抓取前后 `field_atlas_verify` 仍为 15/15。

**本地 fixture 与数据库同步。** `npm run smoke:fulltext` 用本地 HTTP 服务覆盖：版本页 404 后回退到无版本页、清洗实体与 MathML `alttext`、缺 HTML 记 `missing`、FTS 命中、二次运行全部跳过；`smoke:workbench` 覆盖工作台“正文入库”阶段与任务字段。另以临时库验证 `syncAtlas` 在重建时保留仍属语料的正文、删除已不在语料的 `paper_texts` 与 FTS 行。

**边界。** 该结果说明 arXiv HTML 对 2020–2023 年论文的覆盖并不完整：4/70 没有 HTML，工具不能凭空补出正文；也没有回退到 PDF 解析。正文是 LaTeXML 的清洗结果，公式优先取 `alttext`，复杂排版、图表内文字与部分上下标可能缺失；引用正文时应回到 arXiv 原页核对。抓取 70 篇约 4 分钟，受 arXiv 3.2 s/请求限制；工作台默认只抓代表论文，正是为了不把每次建图都拖到全量抓取。

下图保留节点标注完成、方向分析补写前的界面状态；最新 11/11 方向内容以 `directions.json`、`review.md` 和更新后的 `workbench.html` 为准。

![formalized quantum gravity 节点标注完成时的桌面工作台（方向分析补写前）](C:/Users/phrixa/Desktop/第四期/科研-2/bohrium/formalized-quantum-gravity-labeled.png)

**对照证据范围：** QG 同任务 DSH 对照已经补齐，采用相同默认模型、核心 Prompt、初始图谱、权限和输出要求。其结果用于说明步骤整合、结构化写入、证据编号与产物核对方面的优势；原始综述及代表论文摘要一并保留，便于继续开展学科语义复核。

### 3.2 亮点是什么？

**研究结论可以沿着固定证据链回查。** 从工作台的节点可进入关键词、指标和代表论文，再进入单篇摘要与外部标识；综述中的规模与数据库中的记录一致。自动生成的名称和判断不再只是孤立文本，而是带有明确作用范围的注解层。

**同任务对照体现了流程整合优势。** 与未加载插件的基础 Agent 相比，Field Atlas 在相同 11/11 方向覆盖下把模型步骤从 38 步减少为 33 步，并直接完成 SQLite、工作台同步和 16/16 在线核对。优势落在更集中的证据读取、写入和验收路径，而不是只增加一段模型文本。

**保留了否定自动结果的空间。** 三条假边界被人工否决，比“全部自动生成并直接采纳”更能说明工具的使用方式。Field Atlas 提供候选和证据，不要求研究者把聚类邻近、增长值或模型概述视为事实。

**跨领域运行时会降低论断强度。** LLM agents 语料只有 14/455 篇匹配 INSPIRE，系统明确停止引用层分析。这使同一插件可以处理计算机科学语料，同时避免沿用引力波语料中并不成立的引用解释。

**产物可脱离当前会话继续使用。** JSON、SQLite、Markdown、wiki 和离线 HTML 都是独立文件。后续会话或其他工具可直接查询数据库、重渲染综述、复核旧图，不必重新依赖一次对话中的上下文。

### 3.3 遗憾是什么？

- **同任务对照已形成可复用模板。** QG 测试固定了初始图谱哈希、默认模型配置、核心 Prompt、权限和输出 schema，完整保留两组 DSH 轨迹与统一外部检查。后续可将同一模板扩展到其他研究领域，持续积累步骤整合和结构化产物方面的对照证据。
- **真实模型输出仍有语义风险。** 0.7.0 的首轮第二批输出因 4096 token 上限未完整结束，根概述还遗漏了一个一级分支；0.8.0 已改为 4 节点批量、6144 token、截断二分重试，并加入根概述覆盖检查，真实 `deepseek-flash` 回归未再出现截断，根概述覆盖 4/4 分支。但 `verify` 只能检查覆盖率、证据 id 归属与结构一致性，不能判断名称和 open problems 在学科上是否正确；所有 LLM 内容仍需抽查代表论文，`tentative` 条目尤甚。
- **聚类边界受词汇分布限制。** 已实测到内部异质簇及由通用词产生的假边界。TF-IDF 与质心余弦适合提供候选结构，但不能替代领域本体或人工分类。
- **引用数据存在学科偏置。** INSPIRE 对 hep、gr-qc、astro-ph 较适用，对计算机科学语料覆盖不足；引用层关闭后，插件不能回答方向间的引用耦合问题。
- **指标和语料范围有限。** 当前只处理标题与摘要，不阅读论文全文；三年及更短窗口的增长值不用于跨方向比较；尚未实现作者/机构网络、跨语料对比和增量更新，新增论文需要重建。
- **对照方法可继续扩展到长期使用。** 三组真实任务和 QG 同条件对照已形成可复核基础。下一步可在课题组持续研究中记录实际采纳、修改和否决的判断，进一步积累长期使用证据。

# 第二部分｜Nice to Have（鼓励提供）

## 五、开发心得与失败尝试

**正式安装暴露了源码运行无法发现的问题。** 早期包在桌面插件页可见，但组件未运行。直接导入安装副本后得到 `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`：Node 不允许在 `node_modules` 中对 TypeScript 进行类型剥离。修复方式不是要求用户另装构建工具，而是随包提供编译后的 `lib/`，将正式入口改为 JavaScript，并从 desktop profile 的真实安装路径重新导入验证。

**插件“文件存在”不等于插件真正可用。** 真实列表可见还依赖 profile 依赖、bundle 选择和 bundle patch；客户端 factory 也必须返回 `module.exports`。因此默认安装脚本不再在正式安装失败时静默退回不可见 overlay，覆盖层只保留给显式开发模式。这个失败促使验收标准从“启动日志出现”提高为“插件卡片、左侧入口和实际图谱均可见”。

**宿主路由约束必须在真实 DSH 中确认。** 初版工作台使用 POST/DELETE 启动和取消任务，但 DSH 0.2.2 的 WebServer `resource` 只接受 GET/HEAD，实际返回 405 空响应。最终改为带页面级随机操作令牌的 GET 任务操作，并加入无令牌拒绝、单任务互斥和取消回归。这里的关键经验是，浏览器表单成功渲染不能证明后台操作已接通。

**网络等待方式比单纯缩短延迟更重要。** 初版在上一请求结束后再等待固定时间，响应耗时也被串入总等待。改为按主机预留请求起点并限制全局在途数后，INSPIRE 富化明显减少等待，同时通过哈希对账确认语料和结构没有变化。arXiv 的 3.2 s 礼貌间隔保持不变。

**失败保存是工作流设计的一部分。** 自动标注处于构建之后，模型异常不应否定已完成的检索与聚类。0.7.0 将标注失败映射为“图谱完成 + 警告”，并用假模型覆盖成功与失败两条路径。真实 `deepseek-flash` 验证进一步遇到了第二批 `max-tokens`：系统没有写入第一批的部分结果，保留图谱供离线重试，证实了该设计的实际价值；同时也暴露出固定 4096 token 预算和根节点语义覆盖检查的不足。0.8.0 据此改为 4 节点批量、6144 token、截断自动二分，并在根概述后增加一级分支覆盖检查；真实模型回归又暴露了重复节点条目导致整批被拒的问题，现已改为忽略重复与多余项、只校验输入节点是否齐全。

**命令行验收必须核对任务输入和目标产物。** 首次非交互调用未正确传入 QG 任务文本，实际执行了无关的 PTA 流程，QG 的 `directions.json` 仍为 `[]`。改为显式标准输入 `-`、固定 `atlasDir` 并禁止重建后，才完成 11/11 覆盖。这次失败说明不能以进程退出码 0 判定任务成功；最终验收同时检查实际调用事件、目标文件内容和独立 verify 结果，无关 PTA 输出未计入本作品效果。

## 六、真实用户反馈

暂无外部真实用户反馈，不能将本次开发中的需求迭代等同于第三方评价。

本次会话中的实际使用反馈推动了多项明确修改：将“生成图谱”和“查看图谱”整合到同一工作台；在生成后默认调用当前模型撰写节点名称与概述；针对 QG 示例出现的 0/11 方向覆盖，追加真实 DSH 命令行生成，最终补全 11/11 叶子的 33 项 open problems，并要求改用命令行而非界面自动化。0.8.0 进一步把方向分析并入默认生成流程，按测试中遇到的实际问题修复截断丢批、根概述漏分支、空方向误计与在线核对写缓存。0.9.0 增加 arXiv HTML 正文抓取与清洗入库，默认只抓代表论文，并把缺 HTML 与网络失败区分为可续跑状态。相应证据分别是自动打开测试、真实模型日志、0.8.0 真实模型与 headless 回归、0.9.0 的 66/70 正文入库与 FTS 检查；首轮输出截断、根节点概述遗漏、重复节点条目与 4 篇无 HTML 论文也保留为改进证据。

## 指南要求覆盖核对

| 指南要求 | 文档位置与补充情况 |
| --- | --- |
| 作品介绍：名称、介绍、领域、作者、版本、链接 | 均已列出；**作者仍为“待填写”，需提交者提供真实姓名**，其余字段完整 |
| 好任务：问题、具体 Task、实际 Prompt、输入与预期结果 | 第 1.1–1.2 节；包含三组真实任务及 QG 的实际工具流程和验收标准 |
| 好作品：Skill 名称、来源、文件与资源路径 | 第 2.1 节已补充 `field-atlas`、`skill/field-atlas/SKILL.md`，并明确无额外资源目录及实际插件资源位置 |
| 好方法：架构选择、方法取舍与表现 | 第 2.2 节及第 3.1 节网络调度 A/B；明确固定结构计算与模型判断的边界 |
| 好效果：模型、任务完成情况、实际效果、原始产物、耗时 Token | 第 3.1 节真实产物表、模型与成本表、“0.8.0 易用性回归”与“0.9.0 正文抓取与入库回归”；QG 补充 12 步 CLI usage 汇总，未测项目均明示 |
| 对照原则 | 已补充相同默认模型、核心 Prompt、初始图谱与权限的 DSH 基础 Agent 对照；同时保留插件内部网络调度 A/B，两类证据分别呈现 |
| 亮点与遗憾 | 第 3.2–3.3 节；包含根概述遗漏、Token 截断、聚类假边界和学科覆盖限制 |
| 开发心得与失败尝试 | 第五部分；包含安装、宿主路由、网络等待、模型截断和 CLI 输入失败 |
| 真实用户反馈 | 第六部分；区分会话内需求迭代与尚无外部用户反馈 |

## 附件与证据索引

- `field-atlas-0.10.0.zip`：完整提交包，含 0.10.0 插件、Skill、样例、产物、图形工作台截图与验证记录。
- `README.md`：任务动机、完整能力、安装运行、性能与限制。
- `artifacts/verification-dsh-0.2.2.md`：DSH 版本、安装、工具调用、三次核对、性能 A/B、0.7.0/0.8.0 回归、0.9.0 正文入库与 0.10.0 图形工作台记录。
- `artifacts/machine-learning-for-gravitational-waves/review.md`：513 篇真实语料的逐方向综述。
- `artifacts/machine-learning-for-gravitational-waves/survey.md`：边界信号复核及带否证条件的候选选题。
- `artifacts/llm-agents-for-scientific-discovery/review.md`：455 篇跨领域语料的实际产物。
- `samples/gravitational-wave-denoising-sample/`：可离线重放的 70 篇样例；`samples/expected-verify.txt` 记录在线 16/16 输出。
- `bohrium/formalized-quantum-gravity/`：286 篇真实语料的完整图谱、SQLite、含 11 个方向分析的综述、15 份真实模型标注及缓存。
- `bohrium/v080-real-model/atlas/`：0.8.0 真实 `deepseek-flash` 回归产物，含 5 份标注、4 个叶子的 12 项 open problems、`llm-labels.jsonl`、`llm-directions.jsonl`；0.9.0 又在同一图谱上完成 66/70 篇正文入库，`atlas.db` 含 `paper_texts`/`paper_texts_fts`，逐篇记录见 `fulltext.jsonl`。
- `bohrium/v080-headless/out.jsonl`、`bohrium/v080-headless/atlas/`：安装 0.8.0 后的 DSH headless 工具调用轨迹与写入结果。
- `bohrium/v010-gui/`：0.10.0 在真实安装的 DSH 桌面页面上的七张工作区截图（图谱、标注、方向、正文、查询、核对、节点检查）。
- `bohrium/v010-headless/out.jsonl`：0.10.0 headless profile 中 `field_atlas_query` 的调用轨迹。
- `bohrium/formalized-quantum-gravity/directions.json`：11/11 叶子、33 项 open problems、研究思考与跨领域证据。
- `bohrium/formalized-quantum-gravity/dsh-directions-qg-trace.jsonl`：headless DSH 的真实工具调用、最终核对与逐步 Token usage；`dsh-directions-trace.jsonl` 保留首次未正确传入任务的失败轨迹，其 PTA 输出不计入效果。
- `bohrium/qg-ab/base-agent/` 与 `bohrium/qg-ab/field-atlas/`：同任务正式对照的方向产物、综述和原始 DSH 轨迹。
- `bohrium/qg-ab/external-evaluation-summary.json`：统一计算的步骤、计时、Token、工具调用、覆盖与证据编号检查。
- `bohrium/formalized-quantum-gravity/llm-labels.jsonl`：两批成功模型调用的路由、输入和原始响应；`llm-labels.failed-max-tokens.jsonl` 保留首轮截断证据。
- `bohrium/formalized-quantum-gravity-labeled.png`：真实模型标注后的桌面工作台截图。
- `submission/trace/conversation.jsonl`：真实开发与使用轨迹。
