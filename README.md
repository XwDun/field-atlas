# 个人科研插件：领域测绘工作台（Field Atlas）

> **玻尔科学空间版 1.0.0**：支持 0.11.7–0.11.12。安装包见 [v1.0.0 Release](https://github.com/XwDun/field-atlas/releases/tag/v1.0.0)，源码在 [`plugin/`](plugin/)，配套 Skill 在 [`skill/field-atlas/`](skill/field-atlas/)。下方工具与工作台能力说明同时适用于科学空间版；0.11.12 的插件 HTTP `handler(req,res)` 适配已包含在 1.0.0 中。

一个 DSH / 玻尔科学空间插件：输入研究方向与时间窗，自动从 arXiv 取语料、用 INSPIRE 补引用关系、把论文组织成知识树，并把 arXiv HTML 正文清洗后写入本地数据库，生成可由人逐条核对的 LLM wiki。目标不是"生成一篇综述"，而是把"这个领域由哪几块组成、每块的证据是什么、哪两块之间少有往来"变成可检查的对象。

## 一、真实困难：进入新方向时缺的是结构，不是论文

检索本身已经足够好用。真正耗时间的是检索之后：

- 一个中等热度的方向，`abs:"<方向>"` 加上时间窗就是几百篇。按标题浏览只能得到模糊印象，按被引排序又会把近两年的工作全部压掉。
- 领域"由哪几块组成"只存在于研究者的头脑里。写综述时通常先凭经验列小节，再去填论文，小节之间是否有引用往来、体量是否相当，没有证据。
- 让模型直接总结 500 篇摘要，产出的是流畅但不可核对的段落：它会把不同子方向混在一句里，引用编号经不起回查。
- 换一个方向，上面三步要整个重来，且上一次的经验无法复用。

这是一个具体困难：**结构化这一步没有工具，只有手工。** 它直接影响后续所有工作——综述的骨架、选题的判断、以及"这个方向是不是已经饱和"这类问题。

## 二、原做法卡在哪一步

原做法：关键词检索 → 按被引/时间排序 → 逐篇读摘要 → 手工记笔记 → 凭经验归纳小节。

卡在三处：

1. **覆盖偏差**：只读高被引，近两年的新方向读不到；只读前几页，边缘方向整块漏掉。
2. **无法比较**：没有"体量"和"增长"的共同尺度，两个子方向哪个更活跃只能凭感觉。
3. **不可复核**：结论写在笔记里，半年后无法判断当时为什么这么分；换个人重做一遍，结果不同。

插件要改的就是这一步：把"检索—结构化—命名—核对"拆开，结构由语料和固定算法决定，模型只负责命名与解读，每个结论都能落回到具体的 arXiv 编号。

## 三、为什么是 DSH 插件，而不是一个提示词或脚本

- **需要多步、长时、可中断的执行**：一次构建包含 5–40 次 API 请求、聚类、数百个文件写入（约 60–80 秒）。提示词做不到，纯脚本又无法让模型参与判断。
- **需要模型参与，但只在它擅长的位置**：检索式拆解、节点命名、读代表论文写结论——这些是语言判断；而聚类、统计、引用图必须确定、可复现，不能交给模型。
- **产物要被下一次研究直接使用**：固定目录、机读 JSON、可离线重放。插件形态让这套产物在 DSH 里可以被后续会话、其它 Skill 直接引用。
- **可复用**：同一套工具对任何方向成立；Skill 把"如何用"固定下来（`skill/field-atlas/SKILL.md`）。

## 四、插件能力

七个工具（`plugin/src/index.ts`）：

| 工具 | 作用 |
| --- | --- |
| `field_atlas_build` | arXiv 检索（概念组 AND、组内同义 OR）+ INSPIRE 引用增强 + TF-IDF/球面 k-means 层次聚类 + 结构分析 + wiki/图渲染 + 同步 SQLite 与综述草稿 |
| `field_atlas_label` | 写入 LLM 对节点的命名与解读，重渲染 wiki、数据库与综述，不改动结构 |
| `field_atlas_directions` | 为每个细分方向写入 open problems、思考与跨领域交叉，重生成 `review.md` |
| `field_atlas_fulltext` | 抓取 arXiv HTML，清洗正文与章节，写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`；缺 HTML 记 `missing`，可续跑 |
| `field_atlas_query` | 只读 SQL 查询 `atlas.db`（papers / nodes / citations / signals / directions / paper_texts / FTS5） |
| `field_atlas_inspect` | 查看任一节点的证据：关键词与权重、代表论文摘要、上升词、结构信号、已写分析 |
| `field_atlas_verify` | 15 项一致性与溯源检查，可选回查 arXiv（共 16 项） |

产物分三层：

- **结构化**：`atlas.json`（清单）、`corpus.jsonl`（每篇含 INSPIRE 记录与语料内引用）、`tree.json`（节点、成员、关键词、年度、上升词）、`subdirections.json`（叶子方向机读表）、`graph.json`（引用边）。
- **可查询**：`atlas.db`（SQLite，`node:sqlite` 直开，无 npm 依赖；papers/nodes/citations/signals/directions/paper_texts 加 FTS5 全文索引）。每次 build 重写语料派生表，保留仍指向有效节点的 `directions` 与仍在语料中的正文，所以重跑不会丢掉已写的分析和已抓的正文。
- **可阅读**：`review.md` —— 领域地图 + 每个细分方向一节，节内先给「数据观察」（篇数、增长、被引中位数、上升词、边界信号，全部由代码算出），再给「Open problems」「思考」「与其它领域的交叉」（来自 `field_atlas_directions`，按条标注 `grounded` / `tentative`），最后是阅读路径、方法与局限。
- **可交互**：DSH 0.2.x 左侧 **Field Atlas 科研工作台** 将生成与查看整合到同一主面板：填写方向、概念组、时间窗与输出目录，查看进度或取消，完成后自动打开新树；也可打开已有图谱。0.10.0 把七个工具收进六个工作区（图谱、标注、方向、正文、查询、核对）：标注与方向可直接编辑并保存，正文支持后台抓取与取消，SQL 控制台只读查询，核对面板显示逐项结果，右侧“检查报告”调用节点证据工具。0.8.0 起默认在一次任务里完成建图、节点命名与每个叶子的方向分析，表单记住上次输入，状态栏显示阶段进度。中央树缩放/拖拽/折叠，右侧联动概述、open problems、跨领域交叉与论文，支持 SVG/PNG 导出。每个图谱另生成可离线查看的单文件 `workbench.html`。
- 另有 `wiki/`（index/tree/timeline/graph + 每节点页 + 每篇论文页 + SVG 图）、`run.log`、`cache/`（离线重放依据）。

### 0.10.0：七个工具收进图形工作台

- 图谱页增加工作区导航：图谱、标注、方向、正文、查询、核对；生成仍由顶部“＋ 生成图谱”打开原弹窗。
- 标注编辑器按节点改写名称、概述与注意事项，保存时合并现有 `labels.json`，不会只改一个节点就覆盖其它标注；方向编辑器可改 open problems、判断、置信度与跨领域证据行。
- 正文面板展示 `ok/missing/error` 与逐篇字符数，支持代表/全部范围、上限、重抓、离线缓存、后台任务与取消。
- SQL 控制台只读查询 `atlas.db`，内置四个示例，自动追加硬上限并兼容已有 `LIMIT`；核对面板支持离线与在线回查。
- 右侧“检查报告”直接显示 `field_atlas_inspect` 的节点证据；离线 `workbench.html` 保持只读，非图谱工作区提示需在 DSH 中使用。

### 0.9.0：正文抓取、清洗与本地入库

- 新增 `field_atlas_fulltext`：抓取 `arxiv.org/html/<id>`，剥掉脚本/导航/样式与标签，公式取 MathML `alttext`，按章节保存清洗后的正文；写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`。
- 默认只抓每节点代表论文（`scope=representatives`），`scope=all` 才遍历整个语料；每篇按 arXiv 的 3.2 s/请求串行。`status=ok/missing/error` 区分成功、arXiv 无 HTML 与网络失败，404 不再被重试四次。
- 每篇写完立即提交，重跑跳过已完成项；`refresh=true` 才重抓。`html_sha1` 与 `text_sha1` 记录原始页与清洗文本的指纹。
- 工作台新增“生成后抓取代表论文的 arXiv HTML 正文”，默认关闭；勾选后进度条增加“正文抓取与入库”阶段。真实 70 篇量子引力语料中 66 篇有 HTML，清洗后 3,530,126 字符，4 篇 `missing`，0 错误；12 篇代表论文全部可用。

### 0.8.0：按实测问题改的易用性

- 工作台一次生成即可完成建图、节点名称/概述与每个叶子的方向分析；方向分析逐叶写入，失败可续跑，不再需要另开会话调用工具。
- 标注批量由 8 降到 4、上限 6144；`max-tokens` 自动二分重试，单节点提高到 8192。模型重复返回同一节点或额外返回上下文标签时，忽略重复/多余项而不是整批失败。
- 根节点最后生成，提示词列出全部一级分支；生成后检查覆盖，缺项自动重写，仍缺则补确定性句子。
- 空方向不再计为已覆盖；显式清空会删除数据库行。重建会清理不再存在的 wiki 节点/论文页与旧图。
- `verify --online` 不再写 `cache/`，核对前后缓存哈希一致。
- 表单记住上次输入，进度条显示构建、标注与方向分析阶段；关闭对话框任务继续。

真实 `deepseek-flash` 回归、DSH headless 0.8.0 工具回归、0.9.0 正文抓取回归与 0.10.0 图形工作台回归的结果见 `bohrium/Field-Atlas-作品提交文档.md` 第 3.1 节与 `artifacts/verification-dsh-0.2.2.md`。

## 五、安装与运行

测试环境：**DSH 0.2.2-rc.5**（`dsh --version`，当前最新）、Node v24.19.0、Windows 11。插件运行时无 npm 依赖，交付包已包含编译后的 `lib/` JavaScript，用户无需构建；0.1.1-rc.2 上也以 `--patch` 覆盖层方式验证过。

**玻尔科学空间 1.0.0（0.11.7–0.11.12）**：从 [v1.0.0 Release](https://github.com/XwDun/field-atlas/releases/tag/v1.0.0) 下载 `dsh-field-atlas-1.0.0.tgz`，进入 **智能体广场 → 插件 → 添加插件 → 安装本地插件**，启用 `dsh-field-atlas` 后按提示重启。左侧栏出现 **Field Atlas 科研工作台**。0.11.12 的 `webServer.register` 使用 Node `handler(req,res)`，1.0.0 已按宿主能力自动适配；安装验证记录见 [`submission/scix/scix-verification.md`](submission/scix/scix-verification.md)。

**桌面端正式安装（DSH）**：在 **插件 → 添加插件 → 安装第三方插件** 中选择 `<仓库绝对路径>\plugin`，安装并启用后，「已安装插件」出现 `dsh-field-atlas`，左侧出现 **Field Atlas 科研工作台**。Electron 独占管理 desktop profile，因此不要用 `dsh plugin --profile desktop add`，也不要用手工文件路径 insert 代替安装。

命令行 / Web profile 推荐装成 profile bundle（0.2.x 原生方式）：

```powershell
dsh plugin --profile web add "<仓库绝对路径>\plugin"   # package.json 声明 dsh.bundle.patch
dsh --profile web
```

首次 `add` 需要 pnpm（`npm install -g --allow-scripts=pnpm pnpm@latest`），成功后 profile 的 `package.json` 会出现 `dsh.profile.bundles: [..., "dsh-field-atlas"]`。

不装 pnpm 时用覆盖层（兼容 0.1.x）：

```powershell
cd plugin
.\install.ps1 -Overlay        # 仅开发/旧版：生成 patch；默认命令是正式 bundle 安装
dsh --patch "<DSH_HOME>\profiles\web\field-atlas.patch.yml" --profile web
```

以启动日志 `[field-atlas] plugin loaded: seven tools + interactive workbench` 作为加载成功的标志。覆盖层里的 `name` 必须是 `file:///C:/.../src/index.ts`（DSH 以 ESM specifier 加载，裸 `C:\` 路径会报 `ERR_UNSUPPORTED_ESM_URL_SCHEME`），`install.ps1` 会自动转换；bundle 方式按包名解析，并使用包内编译后的 `lib/src/index.js`，因此可在 `node_modules` 中正常激活。

进入左侧 **Field Atlas 科研工作台** 后，点击 **生成图谱**，在同一页面完成参数填写、进度查看、取消与结果自动载入。输出目录留空时写入 `文档/FieldAtlas`；勾选离线模式可复用目标图谱的 `cache/`。0.8.0 默认勾选两个模型步骤：先用当前默认模型为包括根节点在内的所有节点撰写名称与概述，再逐叶子写 open problems、思考与跨领域交叉；请求/响应分别保存为 `llm-labels.jsonl`、`llm-directions.jsonl`。0.9.0 增加可选“抓取代表论文的 arXiv HTML 正文”，默认关闭，约 2–4 分钟，写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`。截断会自动拆分重试，方向分析逐叶落盘、失败可续跑；任一步失败都不会删除已生成图谱。

模型驱动的工具调用已在 headless profile 跑通：`dsh plugin --profile headless add <plugin>` 把插件装成 bundle，配 `DEEPSEEK_API_KEY` 后，模型自己调用 `field_atlas_inspect` / `field_atlas_verify` / `field_atlas_build`，回答里带出只有工具才有的数字（节点名与 31 篇、关键词、11/11、70 篇 5 节点的分段耗时）。密钥由使用者在会话中提供，未写入仓库、缓存或提交包；原始记录（含未配置密钥时的报错）见 `artifacts/verification-dsh-0.2.2.md`。

在 DSH 里的一次完整会话：

```
用 field_atlas_build 建一个方向的知识树：
field="Machine learning for gravitational waves",
concepts=["gravitational wave|gravitational-wave","machine learning|deep learning|neural network"],
from=2018-01-01, to=2025-12-31, outDir=<绝对路径>, maxPapers=520
然后检查返回的叶子方向，用 field_atlas_inspect 读 3 个节点，
用 field_atlas_label 为全部节点命名，最后 field_atlas_verify(online=true)。
```

不启动 DSH 也能跑同一条代码路径（安装验证、CI）：

```powershell
node plugin/scripts/smoke.ts                        # 七个工具的注册与 schema（开发源码）
node plugin/scripts/atlas-cli.ts verify --atlas samples\gravitational-wave-denoising-sample --online
```

样例在 `samples/gravitational-wave-denoising-sample/`（70 篇、5 节点、含 `cache/` 与 `labels-input.json`），预期输出见 `samples/expected-verify.txt`（在线 16/16；离线 15/15）。样例可完全离线重放：

```powershell
node plugin/scripts/atlas-cli.ts build --field "Gravitational-wave denoising (sample)" `
  --concepts "gravitational wave,deep learning|denoising|noise reduction" `
  --from 2020-01-01 --to 2022-12-31 --out samples --max 70 --offline
```

## 六、结果如何核对

每条结论都能落回论文，是因为结构由语料决定、且写入磁盘：

- **可回溯**：每个节点列出成员、代表论文（按到簇质心的余弦排序）、关键词及其 c-TF-IDF 权重；每篇论文有独立页面，含 arXiv/DOI/INSPIRE 链接与摘要。
- **可复现**：论文按 arXiv id 排序后向量化，k-means 固定种子、两种初始化取最优；同一语料两次离线构建的 `tree.json` 逐字节一致（已实测）。`cache/` 保存全部原始响应，重放不需要网络（513 篇的完整重放约 2 秒）。
- **可检查**：`verify` 覆盖 arXiv id 唯一性与格式、叶子覆盖与互斥、节点规模一致性、代表论文归属、INSPIRE 标题一致性（区分"论文改名"与"错配"）、被引数合法性、wiki 内部链接可达性、标注覆盖率、数据库行数与 `tree.json`/`corpus.jsonl` 一致、方向分析覆盖率、综述与交互工作台存在性；`online` 时抽样回查 arXiv 标题。共 15 项。
- **数据库与综述可对账**：`atlas.db` 的 `papers`/`nodes`/`citations` 行数在 `verify` 里与内存对象逐一比对（如 513 篇 / 25 节点 / 3627 条边），`review.md` 的数字直接取自同一份 `tree.json`，因此综述里的每个数都能用 `field_atlas_query` 复算。
- **失败模式显式化**：INSPIRE 覆盖率 <25% 时引用层自动关闭并写入 wiki（LLM-for-science 语料 455 篇中只有 14 篇被 INSPIRE 收录，因此该语料不输出"边界"信号，只输出结构信号）；时间窗 ≤3 年时，wiki 明确提示增长值不可跨方向比较。

## 七、性能：0.2.2 上的实测与调参

DSH 0.2.x 的工具契约要求长任务声明 `timeoutMs` 并观察 `exec.signal`，这恰好对应一次构建 30–60 秒、用户可能中途取消的场景。插件在这个契约下重写了网络层：**按主机预留请求起点 + 全局并发上限**，而不是「上一个请求结束后再等 N 毫秒」。

| 场景 | 改前 | 改后 | 说明 |
| --- | --- | --- | --- |
| 500 篇在线，同一查询 A/B | 54.3 s | 35.2 s | INSPIRE 富化 39.4 s → 15.4 s |
| 200 篇在线 | 38.0 s | 11.9 s | 批次少时并发收益更明显 |
| 513 篇离线重放 | 1.7–2.0 s | 1.9 s | 缓存并行读取；cluster 占 1.0 s |

不变量：A/B 两次运行的 `corpus.jsonl` 与 `tree.json` 的 SHA-256 完全一致（`15B87A05…` / `1972AE14…`），也就是说提速没有改变语料、划分或标签可用性。arXiv 仍保持 3.2 s 起点间隔（其 API 手册的礼貌要求），INSPIRE 起点间隔 450 ms、在途上限 6。剩余时间主要由礼貌间隔决定，不在 CPU：500 篇的聚类、分析、渲染合计约 1.5 s。

调参：`node plugin/scripts/atlas-cli.ts build ... --max-inflight 6 --inspire-delay 450`；把两者设为 `--max-inflight 1 --inspire-delay 600` 可复现改前行为，用于对比。

## 八、这次的实际产出

两轮真实运行（语料、缓存、wiki、图、核对结果都在 `artifacts/`）：

| 语料 | 规模 | 结构 | INSPIRE | 结果 |
| --- | --- | --- | --- | --- |
| 机器学习 × 引力波，2018–2025 | 513 篇 | 25 节点 / 18 叶子 | 502/513，3627 条语料内引用边 | 15/15 检查通过 |
| LLM agents for scientific discovery，2023–2025 | 455 篇 | 27 节点 / 20 叶子 | 14/455（引用层关闭） | 15/15 检查通过 |
| 引力波去噪（样例），2020–2022 | 70 篇 | 5 节点 / 4 叶子 | 70/70，130 条边 | 15/15 检查通过 |

每个语料都带有 `atlas.db` 与 `review.md`：两个真实语料的 18/18、20/20 个细分方向已写入 open problems、思考与跨领域交叉（`directions-input.json` 是写入内容的原文，`directions.json` 是库里的现值），样例 4/4。以引力波语料为例，`review.md` 约 42 KB，逐方向给 3 条可判定的 open problem（每条写明"什么证据能了结它"）、2–4 句判断、2–3 条跨领域交叉，交叉项注明本语料中承载证据的节点或 arXiv 编号。生成这些判断用的是同一批结构数据，读的时候可以对着 `field_atlas_query` 的结果逐条核对。

每个语料另有 `workbench.html`，已用 Edge 对 25 节点的真实树做交互回归：方向点选、右栏联动、open problems、折叠/展开、缩放、搜索、SVG/PNG 导出全部通过，无浏览器异常。DSH 0.2.2 的真实桌面工作台已验证正式安装、左侧一键入口，以及从图形表单离线生成 70 篇 / 5 节点新图谱并自动打开；任务校验、单任务互斥和取消信号另有 smoke 回归。

第一个语料的产物里有一份我按工具输出的结构写的备忘 `artifacts/machine-learning-for-gravitational-waves/survey.md`：一级结构表、18 个叶子方向的体量与增长、四条边界信号的逐条可信度判断（其中三条被判为不可信，原因是混合簇的通用词导致质心接近）、三个候选选题及其否证条件。这份备忘是"工具给候选、人做判断"的分工示例，也是这个插件相对"让模型直接写综述"的差别所在。

需要说明的边界：这两轮运行是本次会话中完成的真实使用，能证明插件在真实语料上跑通、产物可核对；但它还不是你在自己课题里长期使用的证据。若要把"科研收益"这一项做实，需要你用自己方向再跑一次，并在 `survey.md` 里保留你据此做的判断（例如因此排除或增加了某个方向）。

加载与核对的可查记录见 `artifacts/verification-dsh-0.2.2.md`（`dsh --version`、bundle 安装后的启动日志、带 token 的 Web UI 200、`smoke` 与三次 `verify` 的原始输出）。

## 九、已知问题

- **词汇驱动的边界**：同一科学问题的不同表述会被拆到两簇（例如"透镜化引力波"与"CMB 去透镜"共享 lensing 词汇而被合并，反向地，共享 model/data 的异构论文被合并）。语料越大越明显，`maxPapers` 不是越大越好。
- **质心余弦会制造假边界**：三条"边界"信号都指向一个混合簇（数值相对论与模拟设计），其质心接近来自通用词。工具无法自动识别这一点，需要读代表论文。
- **INSPIRE 的学科偏置**：hep/gr-qc/astro-ph 覆盖好，`cs.*` 几乎为零；引用层关闭后，"方向之间是否互相引用"这个问题在这一轮无法回答。
- **增长指标**：≤3 年窗口下主要由领域整体扩张驱动；即便 8 年窗口，它也是"发文速度"而非"重要性"。
- **LLM 标注**：`verify` 只能查覆盖率与链接，语义正确性需抽查；标注里已写入的"该簇内部异质"提示，正是抽查发现后补的。
- **未做**：论文全文（只到摘要）、作者/机构网络、跨语料对比、增量更新（新增论文需重建）。
- **在线构建受礼貌间隔约束**：arXiv 3.2 s/请求、INSPIRE 450 ms/请求已是本插件采用的节奏，500 篇语料里仍有 12–18 秒花在 arXiv 等待上；再压缩就要违反对方的请求约定，不做。

## 十、文件清单

```
plugin/                     插件本体（TS 源码 + 已编译 lib/，安装无需构建）
  src/                      检索、引用、向量化、聚类、分析、渲染、工具注册
  lib/                      正式安装入口与同一条代码路径的编译 JS
  src/db.ts                 SQLite 本地库（node:sqlite，schema/同步/只读查询）
  src/review.ts             综述渲染（数据观察 + 方向分析）
  src/llm-label.ts          可选自动 LLM 标注与请求/响应留痕
  src/workbench.*           交互工作台（数据、只读路由、页面与样式）
  client.js                 DSH 左侧主工作台 + 右栏客户端
  scripts/build.mjs         开发期生成 lib/（TypeScript 仅为开发依赖）
  scripts/smoke.ts          不启动 DSH 的注册检查
  scripts/client-smoke.mjs  客户端模块与标签页契约检查
  scripts/workbench-build-smoke.mjs  工作台生成任务、页面令牌、互斥与取消检查
  scripts/atlas-cli.ts      同一条代码路径的 CLI（build/label/directions/query/inspect/verify）
  install.ps1               生成/安装 patch（自动处理 file:/// 路径）
  cordis.yml, README.md, package.json
skill/field-atlas/SKILL.md  把"如何用"固定成可复用的 Skill
samples/                    70 篇的离线样例 + 预期核对输出 + 已写入的方向分析
artifacts/                  两轮真实运行的完整产物（含 atlas.db、review.md、cache、wiki、图、survey.md、directions-input.json）
```
