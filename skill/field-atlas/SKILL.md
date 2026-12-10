---
name: field-atlas
description: 给定研究方向与时间窗，用 Field Atlas 生成 arXiv 知识树、LLM wiki、可核对的细分方向、SQLite 本地库与一份人类可读综述，并为每个细分方向写出 open problem、判断与跨领域交叉；可进一步抓取 arXiv HTML 正文、清洗后写入本地数据库供检索与精读。
---

# 领域测绘（Field Atlas）

## 何时用

- 进入一个不熟悉的方向，需要先知道「这个领域由哪几块组成」。
- 写综述/立项书前，需要一份可回溯到论文的结构，而不是一堆标题。
- 判断某个子方向是否在升温、哪些方向之间少有引用往来。

不适用：只需要查几篇具体论文（直接用检索）；需要精读单篇（直接读 PDF）。

## 工具优先

七个工具可用时，用它们读写图谱，不要手工解析 `tree.json` / `corpus.jsonl`，也不要手写 `directions.json`：

- 读结构、关键词、代表论文与证据 id：`field_atlas_inspect`。
- 写标注：`field_atlas_label`；写方向分析：`field_atlas_directions`。
- 抓正文：`field_atlas_fulltext`（默认代表论文；`scope: "all"` 才遍历全语料）；取数：`field_atlas_query`；完成后：`field_atlas_verify`。

手工改 JSON 会绕过成员校验、SQLite 同步、`review.md` 重生成和证据 id 过滤，`verify` 也会失去意义。

## 流程

1. **拆概念**。把方向拆成 2–3 个英文概念组，组间 AND，组内同义写法用 `|`。宁可少一组，也不要加入会把语料带偏的词（例如研究 `LLM for science` 时不要加 `autonomous agent`，会把机器人/多智能体系统带进来）。
2. **建图**。`field_atlas_build`，`maxPapers` 取 300–600；时间窗至少 4 年，否则增长指标不可比。记录返回的 `atlas:` 路径。若在工作台操作，保留默认的两个模型复选框，一次完成建图、命名、概述与方向分析；需要正文时再勾选“抓取代表论文的 arXiv HTML 正文”。
3. **读证据**。先看摘要里的一级结构；对最大簇、增长最快的簇、以及任何「名字和关键词不匹配」的簇调用 `field_atlas_inspect`，读三篇代表论文的摘要片段。不要在此步骤就下结论。
4. **标注**。为每个非根节点写 `name`（<=20 字，专家能认出的子方向名）、`summary`（2–4 句：研究什么、用什么证据、与兄弟节点差在哪）、`note`（可选：该簇的已知异质性或阅读提醒）。名称不要照抄关键词三元组；根概述要逐一提到全部一级分支。
5. **核对**。`field_atlas_verify` 加 `online: true`；任何 FAIL 先修数据，不要先写结论。检查 `inspire-join` 的 “retitled” 列表是否真的是改名而不是错配。
6. **写方向分析**。对每个叶子节点调用 `field_atlas_directions`：open problems 写 3 条，每条要说明「什么证据能了结它」；`angles` 写 2–3 句张力与阅读顺序；`crossDomain` 写其它领域、桥接机制，以及本语料里承载证据的节点或 arXiv 编号——先用 `field_atlas_inspect` 取得这些 id。把握不足的标 `tentative`。工具会把它们写进 `atlas.db` 并重生成 `review.md`；重复调用某节点会替换该节点，空条目会清除它。
7. **补正文**（需要精读或全文检索时）。`field_atlas_fulltext` 默认抓每个节点的代表论文，`scope: "all"` 才抓整个语料。工具按 arXiv 的 3.2 s/请求串行抓取，把清洗后的正文写入 `atlas.db` 的 `paper_texts` 与 `paper_texts_fts`；`status=missing` 表示该论文没有 HTML，不要把它当成抓取失败反复重试。查正文用 `field_atlas_query`，例如 `SELECT title, substr(cleaned_text,1,1200) FROM paper_texts WHERE paper_id='...'`，检索用 `paper_texts_fts MATCH`。
8. **写备忘**（`survey.md`）。四块：结构读数（引用工具给的数字）、边界信号的可信度（逐条判断，说明哪条不可信及原因）、2–3 个候选选题（每条给证据、可检验的第一步、否证条件）、阅读路径（每方向 2–3 篇）。明确区分工具输出与自己的推断；「推断」要标出来。

## 质量规则

- 只写工具算出的数字，或自己核对过的数字；不要凭印象补数。
- 边界信号只是候选：质心余弦会把共享 `model/data/analysis` 的异构论文拉近。判断前必须读代表论文。
- INSPIRE 覆盖率 <25% 时工具会关闭引用层；此时不要在备忘里谈「引用耦合」。
- 时间窗 ≤3 年时不要比较各簇的增长值。
- 标注是假设：`verify` 只能查覆盖率与链接，语义正确性需要抽查代表论文。
- 正文是 arXiv HTML 的清洗结果，不是 PDF 的逐字复刻：公式优先取 `alttext`，复杂排版与图表内文字可能缺失；引用正文时回到原文核对。`missing` 是“没有 HTML”，不是“正文为空”。

## 输出位置

`<outDir>/<slug>/`：`atlas.json`、`tree.json`、`subdirections.json`、`graph.json`、`atlas.db`、`review.md`、`workbench.html`、`directions.json`、`fulltext.jsonl`、`wiki/index.md`、`wiki/nodes/*.md`、`wiki/papers/*.md`、`wiki/figures/*.svg`。备忘写在 `wiki/` 同级目录，文件名 `survey.md`。

`review.md` 是工具生成的人类可读综述（每个细分方向含数据观察、open problems、思考、交叉），可以随时由 `field_atlas_directions` 重生成；`survey.md` 是研究者自己的判断，两者不要混写。需要取数时用 `field_atlas_query` 直接查 `atlas.db`（papers / nodes / citations / signals / directions / paper_texts / papers_fts / paper_texts_fts）。

`workbench.html` 是可离线打开的交互查看器：搜索方向、缩放/拖拽/折叠树、点选节点查看 open problems 与交叉、导出 SVG/PNG；离线文件只读。DSH 0.2.x 中直接点击左侧 **Field Atlas 科研工作台**，再点 **生成图谱**，即可在同一主面板填写方向、概念组、时间窗与输出目录，查看进度、取消任务并自动打开生成结果；默认同时勾选“自动撰写节点名称与概述”和“同时撰写每个叶子方向的分析”，一次完成建图、标注与方向分析，模型请求/响应分别留在 `llm-labels.jsonl`、`llm-directions.jsonl`。需要正文时勾选“抓取代表论文的 arXiv HTML 正文”，约 2–4 分钟；全部论文用 `field_atlas_fulltext` 的 `scope: "all"`。0.10.0 起 DSH 工作台还提供图谱、标注、方向、正文、查询、核对六个工作区：可在界面直接修改并保存节点名称/概述与叶子 open problems，选择正文抓取范围并在后台取消，运行只读 SQL，查看逐项核对结果和 `field_atlas_inspect` 节点报告。方向分析按叶子逐个调用模型，通常需 1–4 分钟；失败会保留已完成部分，重新运行只补缺失项。标注与方向判断的语义仍需抽查，未通过人工核对前不要把名称或 open problems 当作确定结论。也可在首页打开已有 `atlasDir`；会话右栏的 **Field Atlas** 页面保留为备选视图。
