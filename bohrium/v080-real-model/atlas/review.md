# Gravitational-wave denoising (sample)：细分方向综述

> 语料：arXiv 2020-01-01 → 2022-12-31，保留 70 篇（arXiv 命中 106）；INSPIRE 覆盖 70/70，语料内引用 130 条。
> 结构：TF-IDF + 球面 k-means 层次划分，5 个节点 / 4 个细分方向，种子 20261203；引用层启用（覆盖率 100%）。
> 分析覆盖：4/4 个细分方向已写入 open problems 与交叉判断。生成时间 2026-12-09 16:04。

## 0. 怎么读

- 「数据观察」由插件从语料计算，条目可回溯到论文；「Open problems」「思考」「交叉」由模型基于同一批数据写成，末尾标注把握程度。
- 括号里的 `n003` 是节点编号，对应 `wiki/nodes/n003.md`；`arXiv:2401.00001` 对应 `wiki/papers/2401.00001.md`。
- 增长值是「近两年发文速率 / 全窗平均速率 − 1」，只在 ≥4 年窗口下可比；≤3 年窗口下不要用它比较方向。

## 1. 领域地图

| 一级方向 | 节点 | 篇数 | 增长 | 被引中位数 | 关键词 |
| --- | --- | ---: | ---: | ---: | --- |
| 深度学习波形检测 | n001 | 31 | -0.32 | 20 | deep、learning、waveform、network |
| 贝叶斯后验神经网络推断 | n002 | 14 | +0.29 | 26.5 | posterior、bayesian、distribution、inference |
| 压缩真空量子噪声抑制 | n003 | 13 | -0.08 | 32 | reduction、squeezed、squeezing、noise |
| 多信使天区定位 | n004 | 12 | -0.13 | 33 | electromagnetic、neutron、star、messenger |

![领域构成](figures/tree.svg)

## 2. 细分方向

### 2.1 深度学习波形检测（n001 · 31 篇 · 增长 -0.32）

研究引力波信号检测与波形生成，覆盖双黑洞、双中子星并合以及爱因斯坦望远镜等场景。代表工作使用卷积神经网络直接检测含噪信号，或将CNN与匹配滤波结合以减少模板计算，并用确定性深度学习生成并合与铃宕波形。与n002的参数后验推断、n003的量子噪声抑制和n004的多信使定位相比，该簇聚焦波形建模与信号检测本身。

#### 深度学习波形检测（n001 · 31 篇 · 增长 -0.32 · 被引中位数 20）

- 关键词：deep、learning、waveform、network、template
- 上升词：`black`、`hole`、`binary`、`matched`
- 代表论文：Detection of Einstein Telescope gravitational wave signals from binary black holes using deep learning（2022 · 14 cites）— arXiv:2211.13789；Employing Deep Learning for Detection of Gravitational Waves from Compact Binary Coalescences（2021 · 10 cites）— arXiv:2110.01883；Deep Learning Model on Gravitational Waveforms in Merging and Ringdown Phases of Binary Black Hole Coalescences（2021 · 21 cites）— arXiv:2101.05685
- 数据观察：篇数在收缩（-0.32），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："black" used in 12 recent vs 4 earlier papers of this node

**Open problems**

1. 真实非高斯、非平稳探测器噪声与 glitch 下的鲁棒性：2211.13789 的 CNN 检测结果来自高斯噪声合成数据，尚未证明对真实噪声伪影稳健；判定方式是使用含 glitch 的真实应变数据做注入-恢复测试，在固定虚警率下比较 ROC/检测效率，若 glitch 被稳定判为信号或检测效率显著下降即构成反例。
2. CNN 与匹配滤波混合流程的虚警率标定与计算收益：2110.01883 用 CNN 在 intrinsic 参数空间定位以减少匹配滤波次数，但摘要未展示端到端背景估计和显著性标定；判定方式为在同一注入集上做背景估计与大规模注入，比较混合流程与纯匹配滤波的 FAR、检测率和总计算量，若 FAR 不可控或 CNN 定位误差抵消计算节省即判定该策略不成立。
3. 确定性深度学习波形生成的外推边界：2101.05685 仅针对非自旋 BBH 的并合与铃宕阶段、以 EOB 波形为匹配目标；判定方式为在自旋、进动、偏心、BNS 或更长旋近段生成波形并与 NR/EOB 计算 match，若 match 低于搜索门槛或匹配滤波无法恢复注入时间/参数即判定外推失败。

**思考**

方法张力在于模板匹配的物理可解释性与 CNN 模板无关检测速度之间的取舍：2110.01883 让 CNN 先在参数空间定位以削减匹配滤波次数，而非完全替代匹配滤波；2211.13789 在 ET 场景下直接做 CNN 分类，但验证限于高斯噪声。已较饱和的是合成高斯噪声中 BBH 信号的分类识别，以及受限参数域内快速生成并合-铃宕波形（2101.05685 对非自旋 BBH 与 EOB 的高匹配）。新人应先读 2110.01883 理解匹配滤波基线与 CNN+匹配滤波混合策略，再读 2211.13789 看 ET 数据规模下的 CNN 架构选择，最后读 2101.05685 看深度学习波形生成的验证方式。

**与其它领域的交叉**

- **计算机视觉**：VGG、ResNet、DenseNet 等图像分类网络与迁移学习可迁移到应变时频图或序列的信号-噪声判别，但需针对非平稳噪声和域偏移做适配。（证据：n001；arXiv:2211.13789）

*判断把握：初步，需要读原文确认*

### 2.2 贝叶斯后验神经网络推断（n002 · 14 篇 · 增长 +0.29）

研究引力波事件参数的快速贝叶斯后验推断与证据估计。方法证据包括神经后验估计、归一化流、DINGO及神经重要性采样，并在LIGO-Virgo事件数据上实现从小时级到分钟级甚至更快的推断，同时提供校正与性能诊断。与n001的检测和波形生成、n003的量子噪声控制、n004的天区定位不同，该簇核心是参数后验分布与贝叶斯推断加速。

#### 贝叶斯后验神经网络推断（n002 · 14 篇 · 增长 +0.29 · 被引中位数 26.5）

- 关键词：posterior、bayesian、distribution、inference、sampling
- 代表论文：Real-time gravitational-wave science with neural posterior estimation（2021 · 387 cites）— arXiv:2106.12594；Complete parameter inference for GW150914 using deep learning（2020 · 133 cites）— arXiv:2008.03312；Neural Importance Sampling for Rapid and Reliable Gravitational-Wave Inference（2022 · 180 cites）— arXiv:2210.05686

**Open problems**

1. 训练分布外后验校准：在噪声非平稳、PSD估计偏差或先验边缘事件上，用同一事件的多组噪声实现和PSD扰动重跑神经后验估计与标准采样，比较后验分位数覆盖率和重要性权重样本效率；若覆盖率系统性偏离名义水平或样本效率塌缩，即判定该问题未解决。
2. 校正后证据与波形模型依赖：对更多事件和不同波形模型组合执行神经重要性采样，检查校正后后验与标准推断的一致性以及log evidence的统计不确定性；若校正后仍出现系统性参数偏移或证据偏差无法由权重诊断解释，即判定存在残余偏差。
3. 全15维后验的模式覆盖与失败识别：在已知真值的模拟注入上用条件归一化流生成后验样本，检查高维后验覆盖、样本效率及失败案例标记；若标准采样能找到而网络建议漏掉的模式，或诊断无法标出失败案例，即判定未解决。

**思考**

方法张力在于摊销式神经后验的分钟级速度与贝叶斯后验、证据可靠性保证之间的取舍；2106.12594与2008.03312展示速度和全维采样，2210.05686用重要性采样补上校正与诊断。纯速度基准已相对饱和，下一步饱和点转向分布外噪声、波形模型系统差和高维模式覆盖。新人应先读2106.12594建立DINGO流程，再读2210.05686理解校正与诊断，最后用2008.03312理解归一化流与15维后验建模。

**与其它领域的交叉**

- **统计稀有事件模拟与重要性抽样**：基于提议分布加权的样本效率诊断和无偏证据估计可迁移到神经后验的验证与失败检测。（证据：n002；arXiv:2210.05686）
- **机器学习中的归一化流密度估计**：条件归一化流提供高维后验的快速采样与密度估计，可迁移为引力波参数推断的生成器。（证据：n002；arXiv:2008.03312）

*判断把握：有语料支撑*

### 2.3 压缩真空量子噪声抑制（n003 · 13 篇 · 增长 -0.08）

研究地面引力波探测器中量子噪声的宽带降低，对象包括压缩真空源、滤波腔及KAGRA、GEO600等探测器。代表工作演示频率相关压缩真空源、千米尺度干涉仪6 dB量子噪声降低，并评估300米滤波腔损耗对压缩幅度和灵敏度的影响。与n001、n002的深度学习算法及n004的多信使观测不同，该簇属于量子光学硬件与噪声抑制技术。

#### 压缩真空量子噪声抑制（n003 · 13 篇 · 增长 -0.08 · 被引中位数 32）

- 关键词：reduction、squeezed、squeezing、noise、technique
- 上升词：`signal`、`binary`、`event`、`gaussian`
- 代表论文：Frequency-Dependent Squeezed Vacuum Source for Broadband Quantum Noise Reduction in Advanced Gravitational-Wave Detectors（2020 · 102 cites）— arXiv:2003.10672；First demonstration of 6 dB quantum noise reduction in a kilometer scale gravitational wave observatory（2020 · 116 cites）— arXiv:2005.10292；Estimation of losses in a 300 m filter cavity and quantum noise reduction in the KAGRA gravitational-wave detector（2020 · 37 cites）— arXiv:2004.00210
- 数据观察：篇数在收缩（-0.08），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："signal" used in 6 recent vs 1 earlier papers of this node

**Open problems**

1. 如何把公里级干涉仪中的压缩真空注入从已演示的 6.03 ± 0.02 dB 提升到第三代探测器设想的 10 dB：需要做包含光束传播损耗、压缩椭偏相位噪声和背散射光的端到端损耗预算计算，并在公里级装置上观测注入前后噪声谱；若某配置在预算内仍达不到 10 dB，或消除单一损耗后仍无改善，则该提升路径被反例否定。
2. 300 m 滤波腔的镜面面形与损耗规格如何限制频率相关压缩的幅度：需要通过原型腔测量或逐项损耗模型计算镜面缺陷、腔内损耗与压缩幅度和 KAGRA 灵敏度之间的关系；若实测损耗满足规格而压缩幅度仍显著低于模型预期，则现有损耗模型或规格设定被反例否定。
3. 频率相关压缩能否在 100 Hz 以下完成压缩椭偏旋转并保持全频带量子噪声降低：应向滤波腔注入压缩真空并测量压缩椭偏角与噪声谱随频率的变化，同时改变相位噪声和背散射光水平做对照；若观察到椭偏旋转但低频辐射压噪声抵消了高频散粒噪声收益，则“全带宽降低”主张被反例否定。

**思考**

方法张力在于滤波腔用频率相关旋转换取宽带量子噪声降低，却同时引入镜面损耗、光束传播损耗、相位噪声和背散射光，压缩幅度越高对损耗越敏感。6 dB 级注入和损耗来源识别已较饱和，但 10 dB 级、低频旋转与全频带净增益仍未闭环；新人应先读 2005.10292 了解探测器实现与损耗控制，再读 2003.10672 和 2004.00210 理解滤波腔与 KAGRA 损耗建模。

**与其它领域的交叉**

- **control engineering**：鲁棒控制与相位、背散射抑制方案可迁移到压缩光注入的压缩椭偏稳定和干涉仪锁定。（证据：n003；arXiv:2005.10292）
- **optical coating and metrology**：镜面面形、表面缺陷和损耗计量方法可迁移到 300 m 滤波腔镜片规格与损耗预算。（证据：n003；arXiv:2004.00210）

*判断把握：初步，需要读原文确认*

### 2.4 多信使天区定位（n004 · 12 篇 · 增长 -0.13）

研究双中子星、中子星-黑洞等并合源的快速天区定位，以支持电磁对应体联合观测和低延迟预警。方法证据包括归一化流、CBC-SkyNet和量化神经网络，从匹配滤波输出或应变数据生成天区后验，并在毫秒至秒级完成定位、预测并合时间。与n001的信号检测、n002的参数后验推断和n003的量子噪声抑制相比，该簇聚焦天区定位与多信使时序需求。

#### 多信使天区定位（n004 · 12 篇 · 增长 -0.13 · 被引中位数 33）

- 关键词：electromagnetic、neutron、star、messenger、observation
- 上升词：`source`、`observation`、`latency`、`coalescence`
- 代表论文：Rapid localization of gravitational wave sources from compact binary coalescences using deep learning（2022 · 36 cites）— arXiv:2207.14522；Pre-merger sky localization of gravitational waves from binary neutron star mergers using deep learning（2022 · 26 cites）— arXiv:2301.03558；Deep Learning with Quantized Neural Networks for Gravitational Wave Forecasting of Eccentric Compact Binary Coalescence（2020 · 29 cites）— arXiv:2012.03963
- 数据观察：篇数在收缩（-0.13），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："source" used in 5 recent vs 0 earlier papers of this node

**Open problems**

1. 预并合定位的校准与外推：需要在不同于训练集的噪声段和信噪比上做注入-恢复，计算CBC-SkyNet/归一化流后验的经验覆盖率，并与BAYESTAR或MCMC在0–60秒预并合窗口比较天区面积；若高置信后验的实际覆盖率显著低于名义值，或真实噪声注入下定位面积不优于基线，即为反例。
2. 毫秒级定位到多信使决策的端到端验证：计算从应变/匹配滤波输出到预警发布的延迟预算，并在固定误报率下统计可观测电磁对应体落入定位区的比例与预警提前量；若GPU推理虽为毫秒级，但排队、校准或触发阈值使端到端提前量不足，或定位区遗漏可观测对应体，则该问题未解决。
3. 偏心、量化与多源型泛化：在偏心e<=0.9注入及BNS/NSBH群体上比较全精度与量化网络的天区后验、并合时间预测和推理速度，观察低信噪比或边界参数下是否退化；若量化带来后验偏移或覆盖率下降，或模型只在训练分布内有效，即判定未解决。

**思考**

该簇的方法张力在于用归一化流或深度网络把贝叶斯天区后验压缩到毫秒级，但速度优势必须用后验校准和端到端多信使时序来兑现；后并合快速定位的速度指标已较饱和，预并合预警、真实噪声鲁棒性和量化部署仍未饱和。新人应先读 2207.14522 理解匹配滤波输出到天区后验的归一化流范式，再读 2301.03558 的预并合设置，最后用 2012.03963 了解偏心与量化部署的边界。

**与其它领域的交叉**

- **实时计算系统与边缘推理**：量化神经网络带来的模型压缩与推理加速可迁移到低延迟天区定位流水线，用于预并合预警的服务化部署。（证据：n004；arXiv:2012.03963）

*判断把握：初步，需要读原文确认*

## 3. 结构信号

本轮没有满足阈值（主题余弦 ≥0.22、跨引率 ≤0.3）的边界信号。

## 4. 阅读路径

- **深度学习波形检测**：「深度学习波形检测」起步读 arXiv:2211.13789
- **贝叶斯后验神经网络推断**：「贝叶斯后验神经网络推断」起步读 arXiv:2106.12594
- **压缩真空量子噪声抑制**：「压缩真空量子噪声抑制」起步读 arXiv:2003.10672
- **多信使天区定位**：「多信使天区定位」起步读 arXiv:2207.14522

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
