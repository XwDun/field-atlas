# Gravitational-wave denoising (sample)：细分方向综述

> 语料：arXiv 2020-01-01 → 2022-12-31，保留 70 篇（arXiv 命中 106）；INSPIRE 覆盖 70/70，语料内引用 130 条。
> 结构：TF-IDF + 球面 k-means 层次划分，5 个节点 / 4 个细分方向，种子 20261203；引用层启用（覆盖率 100%）。
> 分析覆盖：4/4 个细分方向已写入 open problems 与交叉判断。生成时间 2026-12-09 16:06。

## 0. 怎么读

- 「数据观察」由插件从语料计算，条目可回溯到论文；「Open problems」「思考」「交叉」由模型基于同一批数据写成，末尾标注把握程度。
- 括号里的 `n003` 是节点编号，对应 `wiki/nodes/n003.md`；`arXiv:2401.00001` 对应 `wiki/papers/2401.00001.md`。
- 增长值是「近两年发文速率 / 全窗平均速率 − 1」，只在 ≥4 年窗口下可比；≤3 年窗口下不要用它比较方向。

## 1. 领域地图

| 一级方向 | 节点 | 篇数 | 增长 | 被引中位数 | 关键词 |
| --- | --- | ---: | ---: | ---: | --- |
| 深度学习检测与波形建模 | n001 | 31 | -0.32 | 20 | deep、learning、waveform、network |
| 神经后验估计 | n002 | 14 | +0.29 | 26.5 | posterior、bayesian、distribution、inference |
| 量子压缩与噪声抑制 | n003 | 13 | -0.08 | 32 | reduction、squeezed、squeezing、noise |
| 多信使定位与预警 | n004 | 12 | -0.13 | 33 | electromagnetic、neutron、star、messenger |

![领域构成](figures/tree.svg)

## 2. 细分方向

### 2.1 深度学习检测与波形建模（n001 · 31 篇 · 增长 -0.32）

31 篇，用 CNN/残差网络在应变数据中检测双星信号，并讨论波形（含铃宕段）对检测性能的影响。该簇是本样例中最大的一支，关键词 deep、learning、waveform、template 并存。

#### 深度学习检测与波形建模（n001 · 31 篇 · 增长 -0.32 · 被引中位数 20）

- 关键词：deep、learning、waveform、network、template
- 上升词：`black`、`hole`、`binary`、`matched`
- 代表论文：Detection of Einstein Telescope gravitational wave signals from binary black holes using deep learning（2022 · 14 cites）— arXiv:2211.13789；Employing Deep Learning for Detection of Gravitational Waves from Compact Binary Coalescences（2021 · 10 cites）— arXiv:2110.01883；Deep Learning Model on Gravitational Waveforms in Merging and Ringdown Phases of Binary Black Hole Coalescences（2021 · 21 cites）— arXiv:2101.05685
- 数据观察：篇数在收缩（-0.32），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："black" used in 12 recent vs 4 earlier papers of this node

**Open problems**

1. 在 O3/O4 真实噪声上做时移背景估计，计算固定灵敏度下的虚警率（FAR）并与匹配滤波在同一分析片段上逐条对比；只有公开的 FAR 曲线才能判断该检测网络是否达到搜索管线可用标准。
2. 按参数空间分层（偏心、进动、高阶模、长旋进）计算注入-恢复召回率，观察失效究竟发生在哪一个参数切片，从而划出训练分布之外的泛化边界。
3. 用可靠性图与期望校准误差（ECE）检验网络检测分数相对贝叶斯证据比或注入真值的校准；若能给出低信噪比下系统性过度自信的反例，即可说明单一分数不能直接作为下游后验管线的触发条件。

**思考**

这是样本中体量最大但增长为负（-0.32）的一支，2020-2022 年「CNN 直接吃 strain」的范式已趋饱和，后续工作转向预警、glitch 判别和面向爱因斯坦望远镜的噪声条件。对新手，先读 2101.05685 与 2110.01883 能看清「注入-恢复」评测的标准做法，再判断一篇新论文的指标是否可比。真正稀缺的不是检测网络本身，而是与搜索管线同口径的背景估计与分数校准。

**与其它领域的交叉**

- **量子光学与压缩光**：检测网络的输入噪声假设直接依赖探测器灵敏度曲线，必须与量子噪声抑制的实际配置对齐，否则注入所用功率谱与真实数据不一致。（证据：n001；arXiv:2211.13789、arXiv:2110.01883）
- **射电脉冲星计时与射频干扰抑制**：同样面对非高斯瞬态干扰，其「已知模板减除 + 残差分类」的标注策略可迁移到 glitch 判别。（证据：n001；arXiv:2101.05685）

*判断把握：有语料支撑*

### 2.2 神经后验估计（n002 · 14 篇 · 增长 +0.29）

14 篇，用条件密度估计替代 MCMC 给出参数后验，代表工作包括实时神经后验估计与神经重要性采样。

#### 神经后验估计（n002 · 14 篇 · 增长 +0.29 · 被引中位数 26.5）

- 关键词：posterior、bayesian、distribution、inference、sampling
- 代表论文：Real-time gravitational-wave science with neural posterior estimation（2021 · 387 cites）— arXiv:2106.12594；Complete parameter inference for GW150914 using deep learning（2020 · 133 cites）— arXiv:2008.03312；Neural Importance Sampling for Rapid and Reliable Gravitational-Wave Inference（2022 · 180 cites）— arXiv:2210.05686

**Open problems**

1. 在含偏心与高阶模的 15 维以上参数空间逐事件计算经验覆盖概率（coverage），并与名义可信水平比较；覆盖检验是判断 normalizing flow 近似偏差能否接受的最直接计算。
2. 构造训练分布偏移的注入集（真实 O3 噪声、glitch、波形模型失配），观察神经后验是否给出过窄区间，并用重要性采样权重与有效样本量量化偏差，给出系统误差预算。
3. 对数百事件（含低信噪比子集）批处理做墙钟时间与失败率基准，计算相对传统采样的总算力收益；只有目录级基准才能判断毫秒级单事件推断能否支撑一次观测运行。

**思考**

这是样本中被引最高的一支（中位 26.5，代表工作 387 次），因为它把参数估计从小时级压到秒级，直接改变了低延迟警报的工作流，增长 +0.29 说明方法仍在扩散。读这一支要区分「更快」与「更准」：多数论文只报加速比，只有少数（如 2210.05686 的重要性采样）正面处理了偏差。真正的下一道门槛不是单事件速度，而是目录级的覆盖检验与系统误差预算。

**与其它领域的交叉**

- **统计推断与仿真推断（SBI）**：normalizing flow 与 sequential training 来自仿真推断社区，可迁移的是覆盖检验与似然比校准这套评估工具。（证据：n002；arXiv:2210.05686、arXiv:2106.12594）
- **高能物理的矩阵元推断**：同样用网络逼近似然，其系统误差清单（训练样本加权、探测器模拟偏差）可以直接借用到神经后验的偏移评估。（证据：n002；arXiv:2008.03312）

*判断把握：有语料支撑*

### 2.3 量子压缩与噪声抑制（n003 · 13 篇 · 增长 -0.08）

13 篇，讨论压缩真空源与滤波腔损耗对量子噪声的抑制。该簇由检索词 noise reduction 带入，属于仪器物理而非机器学习。

#### 量子压缩与噪声抑制（n003 · 13 篇 · 增长 -0.08 · 被引中位数 32）

- 关键词：reduction、squeezed、squeezing、noise、technique
- 上升词：`signal`、`binary`、`event`、`gaussian`
- 代表论文：Frequency-Dependent Squeezed Vacuum Source for Broadband Quantum Noise Reduction in Advanced Gravitational-Wave Detectors（2020 · 102 cites）— arXiv:2003.10672；First demonstration of 6 dB quantum noise reduction in a kilometer scale gravitational wave observatory（2020 · 116 cites）— arXiv:2005.10292；Estimation of losses in a 300 m filter cavity and quantum noise reduction in the KAGRA gravitational-wave detector（2020 · 37 cites）— arXiv:2004.00210
- 数据观察：篇数在收缩（-0.08），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："signal" used in 6 recent vs 1 earlier papers of this node

**Open problems**

1. 频率相关压缩的宽带化：300 m 滤波腔的损耗测量（2004.00210）表明低频增益受腔镜吸收与散射限制；在保持 6 dB 压缩的同时把有效带宽推到 30 Hz 以下仍无定论。
2. 压缩光与高功率载光的相互作用：热透镜与参量不稳定性导致的压缩退化缺少定量模型，而这正是下一代探测器设计的关键约束。
3. 背向散射噪声与压缩的耦合：需要在真实干涉仪上直接测量相干真空压缩，才能把噪声预算里的各项分离开，否则改进无法归因。

**思考**

硬件主导的一支：篇数少但被引中位数最高（32），门槛在装置而非算法。增长 -0.08，「演示 6 dB」这类里程碑接近饱和，接下来是工程化——腔的鲁棒性、与信号回收的兼容、长期运行中的漂移。对做数据分析的人，这一支给出的是灵敏度曲线的可信区间，决定了注入研究该用什么噪声模型。

**与其它领域的交叉**

- **连续变量量子信息**：压缩态的产生、探测与损耗建模直接来自该领域，滤波腔设计可借用其阻抗匹配语言。（证据：arXiv:2003.10672、arXiv:2005.10292）
- **精密测量与原子干涉**：光机械耦合与频率相关压缩的思路可迁移到原子钟与原子干涉仪的量子噪声抑制。

*判断把握：有语料支撑*

### 2.4 多信使定位与预警（n004 · 12 篇 · 增长 -0.13）

12 篇，围绕并合前预警、天区定位与电磁对应体观测窗口，部分工作用深度学习加速定位。

#### 多信使定位与预警（n004 · 12 篇 · 增长 -0.13 · 被引中位数 33）

- 关键词：electromagnetic、neutron、star、messenger、observation
- 上升词：`source`、`observation`、`latency`、`coalescence`
- 代表论文：Rapid localization of gravitational wave sources from compact binary coalescences using deep learning（2022 · 36 cites）— arXiv:2207.14522；Pre-merger sky localization of gravitational waves from binary neutron star mergers using deep learning（2022 · 26 cites）— arXiv:2301.03558；Deep Learning with Quantized Neural Networks for Gravitational Wave Forecasting of Eccentric Compact Binary Coalescence（2020 · 29 cites）— arXiv:2012.03963
- 数据观察：篇数在收缩（-0.13），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："source" used in 5 recent vs 0 earlier papers of this node

**Open problems**

1. 预警时延与虚警的权衡：pre-merger 定位依赖早期旋进段，需要同时报告「提前多少秒」「天区面积」「虚警率」，目前各文口径不一，无法横向比较。
2. 定位精度是否达到贝叶斯下限：ML 定位接近但尚未系统对比 BAYESTAR 一类贝叶斯定位；需要逐事件对比与失败模式分析（强 glitch、单探测器、低信噪比）。
3. 与电磁观测的接口：天区概率图要转成巡天策略（覆盖概率、延迟、望远镜视场），目前缺少端到端的联测评估，定位好坏仍以面积为代理指标。

**思考**

篇数最少、增长为负（-0.13），却是唯一直接面向观测结果的支线：评价标准应由「望远镜能否抓到对应体」决定，而不是天区面积。样本里 2301.03558 与 2207.14522 代表两条路线——pre-merger 预警与事后快速定位——它们的时延预算差一个量级，选型要看科学目标。

**与其它领域的交叉**

- **时域天文学与巡天调度**：概率图如何排优先级、如何与望远镜排队系统对接，是独立且成熟的问题，可直接借用其调度算法。（证据：arXiv:2207.14522）
- **伽马射线暴定位**：多探测器三角测量与快速天区发布流程可迁移到多信使预警链路。

*判断把握：有语料支撑*

## 3. 结构信号

本轮没有满足阈值（主题余弦 ≥0.22、跨引率 ≤0.3）的边界信号。

## 4. 阅读路径

- **深度学习检测与波形建模**：「深度学习检测与波形建模」起步读 arXiv:2211.13789
- **神经后验估计**：「神经后验估计」起步读 arXiv:2106.12594
- **量子压缩与噪声抑制**：「量子压缩与噪声抑制」起步读 arXiv:2003.10672
- **多信使定位与预警**：「多信使定位与预警」起步读 arXiv:2207.14522

## 5. 方法与局限

- 检索：概念组之间 AND、组内同义写法用 `|`；语料先按 arXiv 编号排序再向量化，因此同一语料两次离线重建的树完全相同。
- 结构：TF-IDF（标题加权）+ 球面 k-means，簇数由体量驱动；每个节点给出关键词、上升词、代表论文与年度分布。
- 引用：INSPIRE 参考列表解析为语料内边；覆盖不足时引用层自动关闭，不输出边界信号。
- 判读：open problems / 思考 / 交叉由模型写成，属于判断而非测量；每条都标了把握程度，读之前先看数据观察。

- 本地数据库：`atlas.db`（SQLite，FTS5 全文索引），可用 `field_atlas_query` 直接查。

## 6. 复现

```text
node plugin/scripts/atlas-cli.ts build --field "Gravitational-wave denoising (sample)" --concepts "gravitational wave,deep learning|denoising|noise reduction" --from 2020-01-01 --to 2022-12-31 --out <dir> --max 70 --offline
node plugin/scripts/atlas-cli.ts label --atlas <dir> --labels labels-input.json
node plugin/scripts/atlas-cli.ts directions --atlas <dir> --input directions-input.json
node plugin/scripts/atlas-cli.ts verify --atlas <dir> --online
```
