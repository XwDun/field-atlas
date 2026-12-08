# LLM agents for scientific discovery：细分方向综述

> 语料：arXiv 2023-01-01 → 2025-12-31，保留 455 篇（arXiv 命中 455）；INSPIRE 覆盖 14/455，语料内引用 10 条。
> 结构：TF-IDF + 球面 k-means 层次划分，27 个节点 / 20 个细分方向，种子 20261203；引用层未启用（覆盖率 3%）。
> 分析覆盖：20/20 个细分方向已写入 open problems 与交叉判断。生成时间 2026-12-04 08:38。

## 0. 怎么读

- 「数据观察」由插件从语料计算，条目可回溯到论文；「Open problems」「思考」「交叉」由模型基于同一批数据写成，末尾标注把握程度。
- 括号里的 `n003` 是节点编号，对应 `wiki/nodes/n003.md`；`arXiv:2401.00001` 对应 `wiki/papers/2401.00001.md`。
- 增长值是「近两年发文速率 / 全窗平均速率 − 1」，只在 ≥4 年窗口下可比；≤3 年窗口下不要用它比较方向。

## 1. 领域地图

| 一级方向 | 节点 | 篇数 | 增长 | 被引中位数 | 关键词 |
| --- | --- | ---: | ---: | ---: | --- |
| 科学工作流智能体 | n001 | 87 | +0.43 | 3 | workflow、scientific、agent、llm |
| 文献理解与科研写作 | n007 | 86 | +0.36 | 28.5 | literature、paper、research、llms |
| 科学基准与能力评测 | n012 | 75 | +0.42 | 0 | benchmark、evaluation、scientific、llms |
| 化学与材料 LLM | n017 | 59 | +0.14 | 12 | chemistry、learning、chemical、language |
| 推理与因果发现 | n020 | 59 | +0.45 | 5 | problem、reasoning、causal、discovery |
| 验证与定理证明 | n024 | 35 | +0.46 | 0 | verification、detect、output、proving |
| 假设生成与自动发现 | n025 | 33 | +0.46 | 15.5 | hypothese、promise、discovery、producing |
| 领域模型微调与预训练 | n026 | 21 | +0.29 | 0 | tuning、fine、training、corpus |

![领域构成](figures/tree.svg)

## 2. 细分方向

### 2.1 科学工作流智能体（n001 · 87 篇 · 增长 +0.43）

87 篇，把 LLM 组织成可执行的科研工作流：多智能体分工、工具调用、仿真与数据处理编排，以及支撑这些流程的云/HPC 基础设施。评价通常看任务完成率与人工介入次数，而不是单轮问答准确率。

#### 领域工作流智能体（n003 · 38 篇 · 增长 +0.46 · 被引中位数 3.5）

- 关键词：workflow、agent、autonomous、multi、simulation
- 代表论文：Advancing Subsurface Discovery and Geothermal Monitoring with an Agentic Artificial Intelligence Framework（2025）— arXiv:2511.03852；DrugPilot: LLM-based Parameterized Reasoning Agent for Drug Discovery（2025）— arXiv:2505.13940；Seismology modeling agent: A smart assistant for geophysical researchers（2025）— arXiv:2512.14429

**Open problems**

1. 领域工具的可靠性：智能体调用领域软件（地震反演、药物设计套件）失败率高，缺少失败恢复与人工接管设计（2511.03852、2512.14429 均报告了成功案例，未报告失败率）。
2. 专家信任的校准：需要可解释的中间产物（参数选择、诊断图），否则领域专家无法审查智能体的结论。
3. 对照实验缺失：缺少与领域专家在同一任务上的时间与质量对照。

**思考**

38 篇、增长 0.46：这是「智能体落地」的主战场，价值取决于领域工具的封装质量。读的时候看它调用了什么工具、失败时怎么办。

**与其它领域的交叉**

- **地球物理与地震学**：反演与成像流程成熟，智能体的价值在于编排而非替代。（证据：arXiv:2512.14429）
- **人机交互**：可解释中间产物与接管机制是专家采用的前提。

*判断把握：有语料支撑*

#### 科学检索增强生成（n005 · 22 篇 · 增长 +0.29 · 被引中位数 1）

- 关键词：query、response、rag、augmented、retrieval
- 上升词：`driven`、`evaluation`、`llm`、`insight`
- 代表论文：Learning to Route: A Rule-Driven Agent Framework for Hybrid-Source Retrieval-Augmented Generation（2025）— arXiv:2510.02388；ScIRGen: Synthesize Realistic and Large-Scale RAG Dataset for Scientific Research（2025）— arXiv:2506.11117；Cross-Disciplinary Knowledge Retrieval and Synthesis: A Compound AI Architecture for Scientific Discovery（2025）— arXiv:2511.18298
- 数据观察：新近信号："driven" used in 9 recent vs 0 earlier papers of this node

**Open problems**

1. 检索与生成的归因：端到端指标无法区分「没检索到」与「用错了」，需要分阶段评测（recall@k、引用忠实度）。
2. 跨学科语义鸿沟：同一概念在不同领域用词不同，需要跨领域查询扩展，而现有数据集多为单领域（2511.18298 是少数尝试）。
3. 引用忠实度：生成的引用是否真的支持论断，需要自动蕴含检验加人工抽检协议。

**思考**

22 篇、增长 0.30：RAG 是科学助手的基础设施，但评测粗糙——大多数论文报端到端准确率，无法指导改进。

**与其它领域的交叉**

- **信息检索**：跨语言/跨领域检索的查询扩展与重排技术可直接迁移。（证据：arXiv:2510.02388）
- **科学计量学**：引用网络可作为检索的先验，提升召回的相关性。（证据：n009）

*判断把握：有语料支撑*

#### 科研计算基础设施（n006 · 17 篇 · 增长 +0.50 · 被引中位数 0）

- 关键词：computing、resource、hpc、cloud、design
- 代表论文：Workflows Community Summit 2024: Future Trends and Challenges in Scientific Workflows（2024）— arXiv:2410.14943；Transforming the Hybrid Cloud for Emerging AI Workloads（2024）— arXiv:2411.13239；LLM Agents for Interactive Workflow Provenance: Reference Architecture and Evaluation Methodology（2025）— arXiv:2509.13978

**Open problems**

1. 智能体与调度器的接口：LLM 智能体提交 HPC 作业需要配额、排队与失败重试语义，当前多为脚本包装，缺少标准接口（2509.13978 只做了溯源侧）。
2. 溯源完整性与开销：用智能体管理溯源数据时，记录的完整性与性能开销缺少评估。
3. 异构资源成本模型：GPU、云与 HPC 的组合成本缺少统一模型，难以做预算约束下的调度。

**思考**

17 篇、增长 0.50：这是被低估的一支——智能体的能力上限常由基础设施决定，而不是模型。

**与其它领域的交叉**

- **工作流系统（Nextflow/Snakemake）**：成熟的 DAG 调度与容错语义可直接复用。（证据：arXiv:2410.14943）
- **云计算经济学**：成本模型决定了智能体该在本地还是云端执行。

*判断把握：有语料支撑*

#### 元数据抽取与数据整理（n004 · 10 篇 · 增长 +0.50 · 被引中位数 0）

- 关键词：metadata、input、illustrate、gpt、enabling
- 代表论文：MOLE: Metadata Extraction and Validation in Scientific Papers Using LLMs（2025）— arXiv:2505.19800；Toward Total Recall: Enhancing FAIRness through AI-Driven Metadata Standardization（2025）— arXiv:2504.05307；Reliable Curation of EHR Dataset via Large Language Models under Environmental Constraints（2025）— arXiv:2511.00772

**Open problems**

1. schema 的领域适配：不同学科的元数据标准差异大，需要可配置 schema 与验证器（MOLE 2505.19800 面向论文元数据，覆盖有限）。
2. 隐私与合规：EHR 类数据涉及隐私，LLM 处理的合规边界与去标识化效果缺少评估（2511.00772 是少数涉及 EHR 的工作）。
3. 人工校对成本：抽取结果的校对工作量常被忽略，需要报告「每篇需人工修正的字段数」。

**思考**

10 篇、增长 0.50：元数据抽取是「脏活」，但决定了数据集能否被复用。评价指标应是校对成本，而不是 F1。

**与其它领域的交叉**

- **数据管理（FAIR 原则）**：FAIR 给出了元数据完备性的判定标准。（证据：arXiv:2504.05307）
- **隐私计算**：去标识化与差分隐私技术决定了医疗数据能否交给 LLM 处理。

*判断把握：有语料支撑*

### 2.2 文献理解与科研写作（n007 · 86 篇 · 增长 +0.36）

86 篇，覆盖从读文献到写论文的整条链路：文献综述生成、引文实践、研究想法评估、同行评审辅助与科学写作。该支被引中位数 28.5，是语料中影响力最高的一支。

#### 研究想法生成与评估（n008 · 35 篇 · 增长 +0.41 · 被引中位数 52）

- 关键词：idea、evaluation、generate、generated、quality
- 代表论文：Large Language Models as Biomedical Hypothesis Generators: A Comprehensive Evaluation（2024）— arXiv:2407.08940；LitLLMs, LLMs for Literature Review: Are we there yet?（2024）— arXiv:2412.15249；Deep Ideation: Designing LLM Agents to Generate Novel Research Ideas on Scientific Concept Network（2025）— arXiv:2511.02238
- 数据观察：被引中位数（52）明显高于全语料（5），本方向已有公认的基础工作

**Open problems**

1. 评审同源性：想法质量由 LLM 评审，与生成器共享先验；需要人类专家盲评或下游实验作为外部效标（2412.15249 评文献综述，2410.09403 评想法，均为 LLM 评审）。
2. 新颖性与可行性的权衡：现有指标偏向新颖，缺少可行性预测（成本、数据可得性、伦理约束）。
3. 文献覆盖偏差：生成的想法集中在高频主题，缺少对低频但重要问题的覆盖度量。

**思考**

35 篇、增长 0.41：与 n025 的区别是这里关注「评估」。目前最缺的不是生成器，而是可信的评分器——这是可以做出差异化的地方。

**与其它领域的交叉**

- **创造力学与认知科学**：新颖性/有用性的双维评价在心理学已有量表，可迁移到 LLM 输出评估。
- **同行评审研究**：评分者间一致性的统计方法（Kappa、ICC）是评估 LLM 评委的现成工具。（证据：n010）

*判断把握：有语料支撑*

#### 引文分析与文献知识图谱（n009 · 22 篇 · 增长 +0.36 · 被引中位数 0）

- 关键词：citation、paper、literature、semantic、research
- 代表论文：How Deep Do Large Language Models Internalize Scientific Literature and Citation Practices?（2025）— arXiv:2504.02767；NLP-AKG: Few-Shot Construction of NLP Academic Knowledge Graph Based on LLM（2025）— arXiv:2502.14192；PaperQA: Retrieval-Augmented Generative Agent for Scientific Research（2023）— arXiv:2312.07559

**Open problems**

1. 抽取误差的传播：实体/关系抽取错误会沿知识图谱传播，需要端到端误差界与人工校验抽样（2502.14192 只报告抽取指标）。
2. 引用意图：引用计数无法区分支持、对比与背景，需要引用意图分类并与论断级证据对齐。
3. 增量构建：新论文每日更新，增量抽取、去重与冲突消解的成本缺少方案。

**思考**

22 篇、增长 0.36：PaperQA（2312.07559）证明了「文献级问答」的可行性，知识图谱路线则更接近可审计。两条路线的评测口径不同，别混着比。

**与其它领域的交叉**

- **科学计量学**：引用网络与共被引分析为图谱提供结构先验。（证据：arXiv:2504.02767）
- **数据库与 ETL**：增量更新、去重与一致性维护是成熟工程问题，可直接借用方案。

*判断把握：有语料支撑*

#### 同行评审辅助（n010 · 22 篇 · 增长 +0.29 · 被引中位数 5）

- 关键词：review、peer、literature、research、human
- 上升词：`literature`、`llm`、`knowledge`、`framework`
- 代表论文：CycleResearcher: Improving Automated Research via Automated Review（2024）— arXiv:2411.00816；Is Your Paper Being Reviewed by an LLM? Benchmarking AI Text Detection in Peer Review（2025）— arXiv:2502.19614；Can LLMs Identify Critical Limitations within Scientific Research? A Systematic Evaluation on AI Research Papers（2025）— arXiv:2507.02694
- 数据观察：新近信号："literature" used in 13 recent vs 0 earlier papers of this node

**Open problems**

1. 评审意见的可操作性：LLM 评审常给泛泛建议，需要「可执行修改」的比例与作者采纳率的实测（2507.02694 评的是「能否指出局限」，不是建议质量）。
2. 检测与规避的对抗：2502.19614 评 AI 文本检测，但检测器在改写下失效；评审场景真正需要的是声明与责任机制，而不是检测。
3. 评分校准：LLM 评分与人类评审的相关性在不同领域差异大，需要分领域的校准曲线。

**思考**

22 篇、增长 0.30：这一支的伦理与制度约束强于技术约束。可做的增量是「评审意见的可操作性指标」，而不是再训练一个评审模型。

**与其它领域的交叉**

- **科学社会学与同行评审制度**：评审的信度与效度研究提供了评价 LLM 评审的框架。
- **NLP 文本检测与水印**：检测技术决定了「AI 参与」能否被识别，但其可靠性有限。（证据：arXiv:2502.19614）

*判断把握：有语料支撑*

#### 科学新闻与科普写作（n011 · 7 篇 · 增长 +0.29 · 被引中位数 0）

- 关键词：audience、reader、article、automatic、writing
- 代表论文：LLM-Collaboration on Automatic Science Journalism for the General Audience（2024）— arXiv:2407.09756；JRE-L: Journalist, Reader, and Editor LLMs in the Loop for Science Journalism for the General Audience（2025）— arXiv:2501.16865；Papers-to-Posts: Supporting Detailed Long-Document Summarization with an Interactive LLM-Powered Source Outline（2024）— arXiv:2406.10370

**Open problems**

1. 事实保真度：科普改写容易夸大结论，需要与原文的蕴含一致性评测（2407.09756 评的是写作质量，不是保真度）。
2. 读者理解度：可读性指标不等于理解，需要以读者理解为终点的实验。
3. 不确定性的表达：科学结论的置信区间如何在科普中保留，与标题党的传播压力直接冲突（2501.16865 的多角色流程是初步尝试）。

**思考**

7 篇、增长 0.29：样本最小的一支，但它连接科研与公众，评价标准应由读者理解与事实保真决定。

**与其它领域的交叉**

- **科学传播学**：受众研究与传播效果测量提供了评估框架。
- **新闻学**：编辑流程与事实核查规范可迁移到人机协作写作。（证据：arXiv:2501.16865）

*判断把握：初步，需要读原文确认*

### 2.3 科学基准与能力评测（n012 · 75 篇 · 增长 +0.42）

75 篇，构建并分析面向科研任务的基准：学科知识问答、图表与多模态理解、工具使用、开放研究任务，以及 AI4Science 的社会视角讨论。该支是“能力边界”的主要证据来源。

#### 学科知识与多模态基准（n013 · 30 篇 · 增长 +0.40 · 被引中位数 0）

- 关键词：benchmark、question、choice、evaluation、assess
- 代表论文：SciKnowEval: Evaluating Multi-level Scientific Knowledge of Large Language Models（2024）— arXiv:2406.09098；PUB: Plot Understanding Benchmark and Dataset for Evaluating Large Language Models on Synthetic Visual Data Interpretation（2024）— arXiv:2409.02617；MatTools: Benchmarking Large Language Models for Materials Science Tools（2025）— arXiv:2505.10852

**Open problems**

1. 基准污染：题目多来自公开教材与考试，可能已进入预训练语料；需要时间切分与私有测试集，而多数基准没有做污染检查。
2. 多模态评测的深度：PUB（2409.02617）评图理解，但读数、单位、误差棒的细粒度错误没有与下游任务（复现实验）挂钩。
3. 工具使用基准的失败恢复：MatTools（2505.10852）类基准评调用成功率，缺少「调用失败后能否恢复」的评估。

**思考**

30 篇、增长 0.40：基准论文的寿命很短，除非能被反复使用。读这一支要看它是否公开了测试集与评分脚本，否则数字不可复核。

**与其它领域的交叉**

- **教育测量学**：题目难度、区分度与信度分析可直接用于基准质量评估。
- **科学可视化理解**：图表阅读的细粒度错误需要与可视化社区的感知研究对照。（证据：arXiv:2409.02617）

*判断把握：有语料支撑*

#### 生物与蛋白任务基准（n014 · 23 篇 · 增长 +0.50 · 被引中位数 0）

- 关键词：protein、bench、task、sequence、comprehensive
- 代表论文：Validation of an LLM-based Multi-Agent Framework for Protein Engineering in Dry Lab and Wet Lab（2024）— arXiv:2411.06029；Protein Large Language Models: A Comprehensive Survey（2025）— arXiv:2502.17504；LAB-Bench: Measuring Capabilities of Language Models for Biology Research（2024）— arXiv:2407.10362

**Open problems**

1. 湿实验验证缺口：蛋白设计基准多为序列/结构层面的打分，缺少表达、折叠、功能的湿实验命中率对照。
2. 基准与真实流程的差距：LAB-Bench（2407.10362）类题目是选择题，真实任务需要多步协议设计与纠错。
3. 数据泄漏：蛋白序列数据库庞大，测试集可能与训练集同源（同家族），需要按家族切分。

**思考**

23 篇、增长 0.50：生物是 AI4Science 中实验验证最成熟、也最昂贵的领域，因此「基准分数 → 湿实验命中」的落差最明显。

**与其它领域的交叉**

- **结构生物学（AlphaFold 生态）**：结构预测模型可作为 LLM 设计输出的第一道物理校验。（证据：arXiv:2502.17504）
- **合成生物学**：湿实验的通量与成本决定了基准该如何设计。

*判断把握：有语料支撑*

#### 开放研究任务与新颖性评测（n015 · 12 篇 · 增长 +0.50 · 被引中位数 0）

- 关键词：frontier、judge、completing、effective、benchmark
- 代表论文：MLR-Bench: Evaluating AI Agents on Open-Ended Machine Learning Research（2025）— arXiv:2505.19955；Measuring LLM Novelty As The Frontier Of Original And High-Quality Output（2025）— arXiv:2504.09389；A Survey of Scientific Large Language Models: From Data Foundations to Agent Frontiers（2025）— arXiv:2508.21148

**Open problems**

1. 评分者一致性：开放式任务基准依赖 LLM 评审，需要报告与人评的一致性（Kappa）与评分稳定性（MLR-Bench 2505.19955 报告了排名，但一致性证据有限）。
2. 新颖性度量的构造效度：2504.09389 用嵌入距离度量新颖性，但「新颖 ≠ 有价值」，需要与专家判断的相关性验证。
3. 环境可复现：开放式任务的算力与数据差异大，结果难以横向比较。

**思考**

12 篇、增长 0.50：这是评测方法本身的前沿，风险在于「用 LLM 评 LLM」的循环。可做的增量是把人评纳入固定协议。

**与其它领域的交叉**

- **教育测量学**：评分信度与效度的统计工具可直接用于开放式任务评估。
- **科学计量学的新颖性指标**：文献新颖性度量（组合创新、CD 指数）可与 LLM 输出对比。（证据：arXiv:2504.09389）

*判断把握：有语料支撑*

#### AI4Science 社会视角（n016 · 10 篇 · 增长 +0.20 · 被引中位数 0）

- 关键词：social、ai4science、concern、perspective、science
- 代表论文：An Interdisciplinary Outlook on Large Language Models for Scientific Research（2023）— arXiv:2311.04929；Bridging AI and Science: Implications from a Large-Scale Literature Analysis of AI4Science（2024）— arXiv:2412.09628；Scientists' Perspectives on the Potential for Generative AI in their Fields（2023）— arXiv:2304.01420

**Open problems**

1. 证据基础薄弱：多为观点与访谈（2304.01420），缺少纵向数据（采用率、产出变化、人员结构）。
2. 责任与署名：LLM 参与研究后的作者身份、责任划分与披露规范缺少统一做法。
3. 不平等：算力与数据获取差异可能扩大领域间差距，需要可测量的指标而非定性讨论。

**思考**

10 篇、增长 0.20：社会视角的论文少但不可省略——它决定了前 19 个方向能否被科研共同体接受。

**与其它领域的交叉**

- **科学社会学**：科研奖励与分工理论可解释采用速度的差异。
- **科研政策与资助**：资助结构影响算力分配，进而影响谁能做 AI4Science。

*判断把握：初步，需要读原文确认*

### 2.4 化学与材料 LLM（n017 · 59 篇 · 增长 +0.14）

59 篇，把 LLM 用于化学与材料：分子性质预测、合成路线、金属有机框架与材料发现流程。该支增长 +0.14，趋于稳定。

#### 化学与材料应用（n018 · 37 篇 · 增长 +0.14 · 被引中位数 27）

- 关键词：chemistry、chemical、science、property、learning
- 上升词：`domain`、`science`、`tool`、`llm`
- 代表论文：34 Examples of LLM Applications in Materials Science and Chemistry: Towards Automation, Assistants, Agents, and Accelerated Scientific Discovery（2025）— arXiv:2505.03049；A Review of Large Language Models and Autonomous Agents in Chemistry（2024）— arXiv:2407.01603；Transformers and Large Language Models for Chemistry and Drug Discovery（2023）— arXiv:2310.06083
- 数据观察：被引中位数（27）明显高于全语料（5），本方向已有公认的基础工作；新近信号："domain" used in 15 recent vs 0 earlier papers of this node

**Open problems**

1. 从演示到闭环：34 例应用（2505.03049）多为单点任务演示，缺少「合成 → 表征 → 反馈」的实验闭环案例与失败率统计。
2. 化学事实性的校验源：分子性质可用 RDKit 等工具校验，但反应条件、安全信息缺少权威校验源，需要工具增强的事实核查协议。
3. 与专用模型的分工基准：图神经网络在性质预测上仍优于通用 LLM，需要明确「LLM 负责规划与解释、专用模型负责预测」的分工评测。

**思考**

37 篇、增长 0.14：体量大但增速最慢，说明早期综述与示例已经饱和。真正的增量在闭环实验与工具编排，不在再列一遍用例。

**与其它领域的交叉**

- **计算化学（DFT、GNN）**：专用模型提供可校验的数值预测，是 LLM 输出的天然检查器。（证据：arXiv:2310.06083）
- **自动化合成实验**：机器人平台决定了「LLM 提议的反应」能否被执行与验证。

*判断把握：有语料支撑*

#### 药物发现与分子设计（n019 · 22 篇 · 增长 +0.16 · 被引中位数 7.5）

- 关键词：learning、exploration、drug、discovery、emergence
- 上升词：`introduce`、`llm`、`data`、`address`
- 代表论文：The Impact of Large Language Models on Scientific Discovery: a Preliminary Study using GPT-4（2023）— arXiv:2311.07361；L^2M^3OF: A Large Language Multimodal Model for Metal-Organic Frameworks（2025）— arXiv:2510.20976；Can AI Agents Design and Implement Drug Discovery Pipelines?（2025）— arXiv:2504.19912
- 数据观察：被引中位数（7.5）明显高于全语料（5），本方向已有公认的基础工作

**Open problems**

1. 端到端管线的对照：2504.19912 让智能体设计与实现药物发现管线，但缺少与人类团队在同一靶点上的对照（时间、成本、命中率）。
2. 安全与合规：双重用途风险与监管要求没有内置于智能体，缺少拒答与审计机制。
3. 多模态表示标准化：MOF（2510.20976）类工作融合结构与文本，但晶体/分子表示的标准化仍缺。

**思考**

22 篇、增长 0.16：增速慢，说明「LLM 做药物发现」的叙事已过峰值，实际产出需要与湿实验和监管对接。

**与其它领域的交叉**

- **药物化学（ADMET）**：成药性预测是现成的专用模型，可作为智能体的评估器。
- **监管科学**：合规要求决定了智能体能否进入真实管线。

*判断把握：有语料支撑*

### 2.5 推理与因果发现（n020 · 59 篇 · 增长 +0.45）

59 篇，研究 LLM 的科学推理能力：因果结构推断、反事实与可执行推理、物理定律发现，以及表格/数学推理。增长 +0.45。

#### 物理定律发现与推理（n021 · 24 篇 · 增长 +0.50 · 被引中位数 8）

- 关键词：problem、agent、ability、laws、paradigm
- 代表论文：A Multi-agent Framework for Physical Laws Discovery（2024）— arXiv:2411.16416；A Survey of Slow Thinking-based Reasoning LLMs using Reinforced Learning and Inference-time Scaling Law（2025）— arXiv:2505.02665；LLM and Simulation as Bilevel Optimizers: A New Paradigm to Advance Physical Scientific Discovery（2024）— arXiv:2405.09783
- 数据观察：被引中位数（8）明显高于全语料（5），本方向已有公认的基础工作

**Open problems**

1. 从拟合到发现：符号回归类任务容易退化为曲线拟合，需要「预测未见实验条件」的外推检验，而不是训练集内的拟合优度。
2. 模拟器保真度的上限：2405.09783 把 LLM 与模拟器做双层优化，但模拟误差会传播为「发现」的误差，需要报告误差传递。
3. 物理约束的硬保证：生成的假设常违反守恒律与量纲一致性，需要内置检查器并统计拦截率。

**思考**

24 篇、增长 0.50：物理是约束最强的领域，也因此最能检验「LLM 是否真的在推理」。目前多数工作停在「提出方程 + 拟合」，离发现还有距离。

**与其它领域的交叉**

- **符号回归与科学机器学习**：SINDy、稀疏回归给出了可比较的基线，LLM 必须在这条基线上证明增量。（证据：arXiv:2411.16416）
- **理论物理（对称性与守恒律）**：守恒律与量纲分析提供了自动检查的硬约束。

*判断把握：有语料支撑*

#### 因果推断与因果智能体（n022 · 19 篇 · 增长 +0.42 · 被引中位数 2）

- 关键词：causal、variable、reasoning、benchmark、structure
- 代表论文：CausalGraph2LLM: Evaluating LLMs for Causal Queries（2024）— arXiv:2410.15939；Executable Counterfactuals: Improving LLMs' Causal Reasoning Through Code（2025）— arXiv:2510.01539；Causal-Copilot: An Autonomous Causal Analysis Agent（2025）— arXiv:2504.13263

**Open problems**

1. 因果图的假设检验：LLM 提出的因果图需要与观测数据做条件独立性检验，当前多为文本层面的合理性判断（CausalGraph2LLM 2410.15939 评的是查询能力）。
2. 反事实的可执行性：2510.01539 用可执行反事实改进推理，但执行环境的保真度决定结论，需要报告模拟误差。
3. 先验与数据的冲突消解：LLM 的领域先验与统计检验冲突时缺少处理规则。

**思考**

19 篇、增长 0.42：因果是少数能用数据检验 LLM 推理的领域，因此值得投入；但多数工作只做「文本因果推理」的基准，没有接数据。

**与其它领域的交叉**

- **因果推断（SCM、do-calculus）**：识别策略与条件独立性检验是判断 LLM 因果结论的硬工具。（证据：arXiv:2504.13263）
- **计量经济学**：自然实验与工具变量的实践，为「从观测数据推断因果」提供了可操作范式。

*判断把握：有语料支撑*

#### 表格与数学推理（n023 · 16 篇 · 增长 +0.41 · 被引中位数 0）

- 关键词：tuning、fine、learning、training、fall
- 代表论文：TableGPT-R1: Advancing Tabular Reasoning Through Reinforcement Learning（2025）— arXiv:2512.20312；SciLitLLM: How to Adapt LLMs for Scientific Literature Understanding（2024）— arXiv:2408.15545；Learning Beyond Pattern Matching? Assaying Mathematical Understanding in LLMs（2024）— arXiv:2405.15485

**Open problems**

1. 数值精度与单位：表格推理常需精确数值，LLM 的浮点运算与单位换算错误率高，需要工具调用与结果校验（TableGPT-R1 2512.20312 仍以语言生成为主）。
2. 表格结构异构：跨论文表格的列语义不一致，需要 schema 对齐与语义解析。
3. 评测泄漏：数学题多来自公开题库，污染风险高，需要私有测试集。

**思考**

16 篇、增长 0.41：表格与数学是「可自动判分」的任务，因此基准多、结论清楚；难点在于工具调用与精度，而不是语言能力。

**与其它领域的交叉**

- **数据库与表问答**：Text-to-SQL 的执行式评测可直接迁移到科学表格。
- **数学教育**：解题步骤的评分标准可用于过程性评估。（证据：arXiv:2405.15485）

*判断把握：有语料支撑*

### 2.6 验证与定理证明（n024 · 35 篇 · 增长 +0.46）

35 篇，关注 LLM 输出的可验证性：自动定理证明、逻辑缺陷检测、数学推理的形式化检验。增长 +0.46。

#### 验证与定理证明（n024 · 35 篇 · 增长 +0.46 · 被引中位数 0）

- 关键词：verification、detect、output、proving、theorem
- 代表论文：Beyond Correctness: Exposing LLM-generated Logical Flaws in Reasoning via Multi-step Automated Theorem Proving（2025）— arXiv:2512.23511；A Survey on Mathematical Reasoning and Optimization with Large Language Models（2025）— arXiv:2503.17726；Knowledge Augmented Complex Problem Solving with Large Language Models: A Survey（2025）— arXiv:2505.03418

**Open problems**

1. 形式化与自然语言的落差：定理证明基准多在 Lean/Isabelle 上评成功率，但绝大多数科研论证无法形式化；需要「步骤可检查」的自然语言推理评估协议（步骤级引用、可反驳性），而不是只看最终答案（2512.23511 指出逻辑缺陷检测本身缺少基准）。
2. 验证器的独立性：用 LLM 校验 LLM 输出会共享同类错误，需要引入独立检查器（符号工具、数值实验、数据库比对），并报告检查器的漏检率。
3. 失败归因：证明任务的失败常来自形式化翻译而非推理，评测需要把「翻译错误」与「推理错误」分开统计，否则改进方向会被误导。

**思考**

35 篇、增长 0.46：这一支的方法论最接近「可验证」，也因此最容易被高估——形式化领域的成功不等于科研论证的可验证性。读的时候先看验证器是什么，再看成功率。

**与其它领域的交叉**

- **形式化数学（Lean/mathlib）**：形式化库提供了唯一可靠的 ground truth，可作为验证器校准的标尺。（证据：arXiv:2503.17726）
- **软件工程与程序验证**：静态分析、契约检查与测试生成的组合，可直接用作 LLM 输出的外部检查器。

*判断把握：有语料支撑*

### 2.7 假设生成与自动发现（n025 · 33 篇 · 增长 +0.46）

33 篇，端到端的自动发现尝试：假设生成、批判性筛选（CriticAL）、蛋白质组学等领域的自主探索。被引中位数 15.5。

#### 假设生成与自动发现（n025 · 33 篇 · 增长 +0.46 · 被引中位数 15.5）

- 关键词：hypothese、promise、discovery、producing、human
- 代表论文：CriticAL: Critic Automation with Language Models（2024）— arXiv:2411.06590；Many Heads Are Better Than One: Improved Scientific Idea Generation by A LLM-Based Multi-Agent System（2024）— arXiv:2410.09403；Automating Exploratory Proteomics Research via Language Models（2024）— arXiv:2411.03743
- 数据观察：被引中位数（15.5）明显高于全语料（5），本方向已有公认的基础工作

**Open problems**

1. 评价的循环性：假设的新颖性与有用性常由 LLM 评委打分，而评委与生成器同源；需要人类专家盲评或后续实验命中率作为外部效标（2410.09403 用 LLM 集成评审，2411.06590 用 critic 模型，都是同源评估）。
2. 从假设到实验的转化率：2411.03743 展示了自动化蛋白质组学研究流程，但缺少「生成假设 → 设计实验 → 执行 → 结果回填」的闭环成功率统计。
3. 偏离度控制：过度新颖意味着不可行，过度保守意味着重复；需要可调的偏离度参数与可行性预测器，而不是单一的新颖性分数。

**思考**

33 篇、增长 0.46：这是 AI4Science 里最容易被夸大的一支，因为「生成想法」的演示成本极低。区分真假进展的标准只有一个——有没有被实验或专家盲评验证。

**与其它领域的交叉**

- **科学哲学（发现逻辑与可证伪性）**：可证伪性、辅助假说等概念给出了评估生成假设的判据，比 LLM 打分更严格。
- **自动化实验室（self-driving lab）**：闭环执行能力决定了假设能否被检验，两边需要共享实验描述格式。（证据：arXiv:2411.03743）

*判断把握：有语料支撑*

### 2.8 领域模型微调与预训练（n026 · 21 篇 · 增长 +0.29）

21 篇，讨论科学领域模型的后训练：继续预训练、LoRA 微调、领域语料构建（地质、气候、历史语言学）。

#### 领域模型微调与预训练（n026 · 21 篇 · 增长 +0.29 · 被引中位数 0）

- 关键词：tuning、fine、training、corpus、train
- 上升词：`diverse`、`framework`、`time`、`benchmark`
- 代表论文：Pretraining Language Models for Diachronic Linguistic Change Discovery（2025）— arXiv:2504.05523；Low-Rank Adaptation for Foundation Models: A Comprehensive Review（2024）— arXiv:2501.00365；GeoGalactica: A Scientific Large Language Model in Geoscience（2023）— arXiv:2401.00434
- 数据观察：新近信号："diverse" used in 9 recent vs 0 earlier papers of this node

**Open problems**

1. 领域预训练与检索的等算力对比：GeoGalactica（2401.00434）类工作报告继续预训练的领域增益，但缺少同一 token 预算下与 RAG 的直接比较，无法判断该把预算花在哪。
2. 灾难性遗忘的量化：领域微调后通用科研能力（长文推理、工具调用）的保留率缺少测量，现有评估多用通用基准，敏感度不足。
3. 数据许可与可复现：领域语料常不可公开，结果无法复现；需要数据卡与可公开的代理数据集。

**思考**

21 篇、增长 0.29：领域模型的热度在下降，因为 RAG 与长上下文吃掉了大部分需求。仍值得做的是「数据治理」与「遗忘控制」，而不是再训一个领域底座。

**与其它领域的交叉**

- **信息检索（RAG）**：同一知识注入目标的另一条路线，必须做等算力对照才有结论。（证据：n005）
- **领域科学数据治理**：语料的许可、去重与时效性决定了领域模型能否长期维护。

*判断把握：有语料支撑*

## 3. 结构信号

引用层未启用：INSPIRE 覆盖率不足以判断方向之间是否互相引用，本节只列结构信号，不列边界信号。

## 4. 阅读路径

- **科学工作流智能体**：「领域工作流智能体」起步读 arXiv:2511.03852；「科学检索增强生成」起步读 arXiv:2510.02388
- **文献理解与科研写作**：「研究想法生成与评估」起步读 arXiv:2407.08940；「引文分析与文献知识图谱」起步读 arXiv:2504.02767
- **科学基准与能力评测**：「学科知识与多模态基准」起步读 arXiv:2406.09098；「生物与蛋白任务基准」起步读 arXiv:2411.06029
- **化学与材料 LLM**：「化学与材料应用」起步读 arXiv:2505.03049；「药物发现与分子设计」起步读 arXiv:2311.07361

## 5. 方法与局限

- 检索：概念组之间 AND、组内同义写法用 `|`；语料先按 arXiv 编号排序再向量化，因此同一语料两次离线重建的树完全相同。
- 结构：TF-IDF（标题加权）+ 球面 k-means，簇数由体量驱动；每个节点给出关键词、上升词、代表论文与年度分布。
- 引用：INSPIRE 参考列表解析为语料内边；覆盖不足时引用层自动关闭，不输出边界信号。
- 判读：open problems / 思考 / 交叉由模型写成，属于判断而非测量；每条都标了把握程度，读之前先看数据观察。

- 本地数据库：`atlas.db`（SQLite，FTS5 全文索引），可用 `field_atlas_query` 直接查。

## 6. 复现

```text
node plugin/scripts/atlas-cli.ts build --field "LLM agents for scientific discovery" --concepts "large language model|LLM,scientific discovery|scientific research" --from 2023-01-01 --to 2025-12-31 --out <dir> --max 470 --offline
node plugin/scripts/atlas-cli.ts label --atlas <dir> --labels labels-input.json
node plugin/scripts/atlas-cli.ts directions --atlas <dir> --input directions-input.json
node plugin/scripts/atlas-cli.ts verify --atlas <dir> --online
```
