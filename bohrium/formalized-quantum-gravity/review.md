# formalized quantum gravity：细分方向综述

> 语料：arXiv 2021-01-01 → 2026-12-08，保留 286 篇（arXiv 命中 286）；INSPIRE 覆盖 285/286，语料内引用 121 条。
> 结构：TF-IDF + 球面 k-means 层次划分，15 个节点 / 11 个细分方向，种子 20261203；引用层启用（覆盖率 100%）。
> 分析覆盖：11/11 个细分方向已写入 open problems 与交叉判断。生成时间 2026-12-08 15:00。

## 0. 怎么读

- 「数据观察」由插件从语料计算，条目可回溯到论文；「Open problems」「思考」「交叉」由模型基于同一批数据写成，末尾标注把握程度。
- 括号里的 `n003` 是节点编号，对应 `wiki/nodes/n003.md`；`arXiv:2401.00001` 对应 `wiki/papers/2401.00001.md`。
- 增长值是「近两年发文速率 / 全窗平均速率 − 1」，只在 ≥4 年窗口下可比；≤3 年窗口下不要用它比较方向。

## 1. 领域地图

| 一级方向 | 节点 | 篇数 | 增长 | 被引中位数 | 关键词 |
| --- | --- | ---: | ---: | ---: | --- |
| 量子引力形式体系 | n001 | 147 | +0.00 | 6 | quantum、gravity、formalism、theory |
| 黑洞视界与量子修正 | n007 | 79 | +0.71 | 5 | black、hole、horizon、entropy |
| 量子引力时间与关系动力学 | n011 | 60 | -0.10 | 5 | quantum、gravity、formalism、classical |

![领域构成](figures/tree.svg)

## 2. 细分方向

### 2.1 量子引力形式体系（n001 · 147 篇 · 增长 +0.00）

该节点聚焦量子引力的形式体系与理论构造，论文147篇，关键词集中在量子、引力、形式化、时空与场。代表工作涉及最小群表示下的纠缠与Berry相位、微扰量子引力宇宙学以及群场论的Hilbert空间表述。

#### 边界CFT与全息对偶（n002 · 38 篇 · 增长 +0.42 · 被引中位数 6）

- 关键词：boundary、cft、theory、quantum、gravity
- 上升词：`framework`、`perturbative`、`spacetime`、`geometry`
- 代表论文：Triangulating quantum gravity in AdS$_3$（2025 · 40 cites）— arXiv:2507.12696；Finite cut-off JT and Liouville quantum gravities on the disk at one loop（2024 · 19 cites）— arXiv:2404.03748；Superspace worldline formalism approach to Quantum Gravity: dimensional reduction and Holography（2026 · 1 cites）— arXiv:2601.07382
- 数据观察：边界信号与「正则量子引力时间演化」：topic cosine 0.41; only 0/28 papers of the smaller side cite across

**Open problems**

1. 三角剖分给出的 OPE 系数高斯系综修正，是否与同一中心荷下 CFT bootstrap 数值或可积模型的精确数据相符：判定条件是把 2507.12696 类型的准局域振幅在有限 c 下展开到一阶以上，与数值 bootstrap 的 OPE 数据逐点比对，若偏差随三角剖分细化而收敛则支持该字典。
2. Liouville/JT 圆盘配分函数的 1/|c| 展开高阶项能否被非微扰定义（resurgence 或最小弦/矩阵模型）确认：需要算出次次领头阶并与 DOZZ 或矩阵模型的精确结果比较，若高阶项可由瞬子求和复现则说明该展开渐近而非发散。
3. Keldysh 配分函数与欧氏 3D 引力配分函数的等价是否只在线性化或特定拓扑下成立：判定条件是在非球面拓扑或加入物质场后显式计算两边，若等价关系破裂则给出该对应成立的边界条件。

**思考**

本节点把“边界数据”当作全息字典的入口，方法上的共同货币是配分函数与半经典鞍点。三篇代表工作分别落在 3D 引力三角剖分、2D JT/Liouville 单圈、以及超空间世界线，说明节点内部技术路线并不统一，只是共享 boundary/CFT 词汇。引用中位数仅 6、边界跨簇引用为 0，提示这是一个“共享词汇、少共享技术”的小区，新手宜先掌握 2D 引力的精确解再读 3D 结果。

**与其它领域的交叉**

- **random matrix theory and 2D gravity**：OPE 系数的高斯系综与三角剖分的计数结构同矩阵模型/拓扑递归共享同一套技术，可把 3D 结果接到精确 2D 解上做交叉检验。（证据：n002；arXiv:2507.12696、arXiv:2404.03748）
- **non-equilibrium quantum field theory**：Keldysh 形式为“实时”引力路径积分提供与欧氏配分函数对照的计算框架，可用于检验时间参数在边界对应中的角色。（证据：n002；arXiv:2601.07382）

*判断把握：有语料支撑*

#### 宇宙学微扰与有效量子引力（n003 · 30 篇 · 增长 +0.00 · 被引中位数 9.5）

- 关键词：cosmology、perturbative、formalism、construction、quantum
- 上升词：`dimensional`、`develop`、`gravitational`、`integral`
- 代表论文：Nonminimal Higgs Inflation and Initial Conditions in Cosmology（2022 · 4 cites）— arXiv:2212.13077；Physical Predictions in Closed Quantum Gravity（2026 · 13 cites）— arXiv:2602.13387；Locally covariant approach to effective quantum gravity（2022 · 9 cites）— arXiv:2212.07800
- 数据观察：被引中位数（9.5）明显高于全语料（5），本方向已有公认的基础工作；边界信号与「非交换几何量子引力模型」：topic cosine 0.5; only 1/29 papers of the smaller side cite across；新近信号："dimensional" used in 6 recent vs 1 earlier papers of this node

**Open problems**

1. 闭宇宙在每个 superselection sector 内物理 Hilbert 空间为一维、却仍要产生统计稳定的测量结果，这一矛盾需要显式模型来化解：判定条件是构造一个 sector 内可计算退相干与概率分布的模型，并检验其半经典极限是否复现经典概率。
2. 局部协变有效场论的截断是否可以系统映射到暴胀观测量：需要把 BV-BRST 截断阶数对 n_s、r 及跑动的定量影响算出来，与 Planck/BICEP 数据比较，若截断误差远小于测量误差则该有效描述可用。
3. 非最小 Higgs 暴胀的初始条件在量子修正下是否仍是“典型”的：判定条件是用路径积分计算初始条件分布并比较不同 preheating/spectator 设定下的预言，若预言对初始条件测度敏感则说明该模型缺乏紫外完成。

**思考**

节点把微扰量子引力当作可计算的有效理论，用局部协变性加 BV-BRST 保证自洽，再把结果接到早期宇宙观测。三条代表路线（非最小 Higgs 暴胀、闭宇宙物理预言、局部协变有效引力）之间的方法论差别大于其对象差别，说明“有效”在此承担了不同含义。增长为 0、中位引用 9.5，是一个稳定但未爆发的小区，读文献时应先确认作者所用“有效”的确切所指。

**与其它领域的交叉**

- **particle phenomenology**：非最小耦合 Higgs 的能标与粒子物理约束直接压缩暴胀参数空间，使宇宙学预言可被对撞机与精度电弱数据反推。（证据：n003；arXiv:2212.13077）
- **algebraic quantum field theory**：局部协变性与 BV-BRST 是弯曲时空 QFT 的成熟工具，可直接迁移为量子引力的微扰构造准则。（证据：n003；arXiv:2212.07800）

*判断把握：有语料支撑*

#### 非交换几何量子引力模型（n004 · 29 篇 · 增长 -0.28 · 被引中位数 5）

- 关键词：model、noncommutative、space、geometry、coordinate
- 上升词：`symmetry`、`breaking`、`non`、`deformation`
- 代表论文：Quantum gravity on finite spacetimes and dynamical mass（2022 · 6 cites）— arXiv:2206.02259；Field Theories on Quantum Space-Times: Towards the Phenomenology of Quantum Gravity（2024 · 2 cites）— arXiv:2407.02023；Quantum Gravity: are we there yet?（2024 · 5 cites）— arXiv:2402.18536
- 数据观察：篇数在收缩（-0.28），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；边界信号与「Weyl共形引力的BRST量子化」：topic cosine 0.47; only 0/29 papers of the smaller side cite across；边界信号与「非交换几何量子引力模型」：topic cosine 0.5; only 1/29 papers of the smaller side cite across

**Open problems**

1. 非交换时空给出的色散关系修正能否与普通有效场论在观测上区分：判定条件是针对具体谱三支或 fuzzy 球模型算出群速度修正，并与 Fermi-LAT/GRB 时延界限比较，若修正落在已被排除的参数区则该模型被证伪。
2. 量子黎曼几何中的动力学质量能否导出广义相对论的连续极限：需要构造一族有限离散空间并证明其谱维数与曲率收敛到光滑流形，若谱维数在细化下不收敛则该构造不构成引力候选。
3. 量子群形变（如 kappa-Poincaré）的对称性破缺与双相对论的多粒子运动学是否相容：判定条件是在形变余积下检验守恒律与加法规则，若不同观察者的能量阈限不一致则该形变不能作为物理框架。

**思考**

节点以“模型构建”为共同语汇：从有限离散空间、矩阵代数到量子群形变，都是先给代数再问几何。代表综述的题目本身带反思意味，说明领域内部对“是否已到达”存在分歧；增长为负、silhouette 接近零，反映这是一个方法发散、尚未收敛的模型集合。新手需区分“非交换几何作为数学框架”与“作为量子引力候选”两种主张。

**与其它领域的交叉**

- **particle astrophysics**：量子时空的色散修正可直接进入宇宙线与伽马暴传播计算，从而把代数模型转成可检验的运动学预言。（证据：n004；arXiv:2407.02023）

*判断把握：有语料支撑*

#### Weyl共形引力的BRST量子化（n005 · 29 篇 · 增长 -0.17 · 被引中位数 11）

- 关键词：correlator、condition、symmetry、graviton、group
- 上升词：`finite`、`asymptotic`、`admit`、`described`
- 代表论文：Quantum Theory of Weyl Invariant Scalar-tensor Gravity（2022 · 11 cites）— arXiv:2204.11200；Conformal Symmetry in Quantum Gravity（2024 · 11 cites）— arXiv:2403.04056；BRST Formalism of Weyl Conformal Gravity（2022 · 17 cites）— arXiv:2209.14533
- 数据观察：篇数在收缩（-0.17），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；边界信号与「Weyl共形引力的BRST量子化」：topic cosine 0.47; only 0/29 papers of the smaller side cite across

**Open problems**

1. choral 超对称（IOSp(8|8) 与 IOSp(10|10)）在量子化后是精确对称还是仅规范固定后的残余：判定条件是在圈图层面验证该超代数的 Ward 恒等式并算出可能的反常系数，若反常非零则该对称只是形式上的。
2. Weyl 共形引力的鬼场与负模是否在 BRST 上同调中被完全消除（即物理态空间是否正定）：需要显式计算上同调代表的内积符号，或证明其与 Lee-Wick 型理论等价，若存在负范数物理态则该量子化不 unitary。
3. 渐近 BMS 对称与有限距离边界条件如何匹配：判定条件是在 Weyl 规范固定后计算渐近荷代数的中心荷，并与 3D/4D 已知结果比较，若中心荷依赖规范选择则需重新定义可观测荷。

**思考**

节点把“共形对称性如何在量子化后存活”压缩成一个技术问题：选扩展 de Donder 与标量规范，再读 BRST 上同调与 choral 超代数。三篇代表工作共享几乎相同的规范固定方案，内部一致性高但独立检验少（中位引用 11、silhouette 0.016）。上升词出现 finite/asymptotic/BMS，提示重心正从纯形式化转向边界与渐近结构。

**与其它领域的交叉**

- **higher-spin gauge theory**：IOSp 型超代数与高自旋代数的结构相近，其规范固定与单位性技术可互相借用。（证据：n005；arXiv:2204.11200）

*判断把握：初步，需要读原文确认*

#### 圈量子引力自旋网络（n006 · 21 篇 · 增长 -0.14 · 被引中位数 4）

- 关键词：network、spin、loop、lqg、state
- 上升词：`derive`、`space`、`area`、`definition`
- 代表论文：Spin-networks in the ZX-calculus（2021 · 13 cites）— arXiv:2111.03114；Entanglement entropy in Loop Quantum Gravity and geometrical area law（2025 · 4 cites）— arXiv:2510.26922；Holographic maps from quantum gravity states as tensor networks（2021 · 28 cites）— arXiv:2105.06454
- 数据观察：篇数在收缩（-0.14），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断

**Open problems**

1. 规范不变导致 Hilbert 空间非因子化时，纠缠熵的面积律是否在连续极限下仍成立：判定条件是在逐步细化的自旋网络图序列上计算 von Neumann 代数熵，检验其领头项是否收敛到 Bekenstein-Hawking 面积项且系数与 Immirzi 参数无关。
2. ZX-calculus 的重写规则能否构成 SU(2) 表示论的完备且高效图形演算：需要证明重写系统对自旋网络不变量的完备性并给出复杂度界，若存在无法归约的图对则完备性不成立。
3. 张量网络全息映射在什么条件下精确复现 Ryu-Takayanagi 公式：判定条件是计算边界约化密度矩阵的熵与 bulk 极小面面积，比较多类图（含开放图）上的偏差，若偏差随图增大而消失则给出该映射的适用域。

**思考**

节点共享“图/网络”语言，但三种用法差异很大：ZX-calculus 是量子计算的图形语言、von Neumann 代数是熵的定义工具、张量网络是全息映射的构造。代表论文彼此引用稀疏（中位引用 4），说明这是一个由词汇而非方法凝聚的小区。上升词中 area/definition/spacetime 上升，暗示重心正从纯组合结构转向几何与熵的可观测对应。

**与其它领域的交叉**

- **quantum computing (ZX-calculus)**：量子电路的图形演算可直接表达 SU(2) 自旋网络，从而把量子信息中的重写与优化工具带入 LQG 计算。（证据：n006；arXiv:2111.03114）
- **operator algebras / quantum information**：非因子化 Hilbert 空间上的代数熵定义可迁移到一般规范不变系统，为面积律提供严格语言。（证据：n006；arXiv:2510.26922）

*判断把握：有语料支撑*

### 2.2 黑洞视界与量子修正（n007 · 79 篇 · 增长 +0.71）

该节点研究黑洞视界、热力学与量子引力修正，79篇论文。代表工作包括弯曲动量空间导致的BTZ黑洞质量、视界半径、Hawking温度与Bekenstein-Hawking熵的有限Planck尺度修正，ModMax黑洞在GUP与等离子体环境下的热与光学特征，以及rainbow引力中quintessence包围Schwarzschild黑洞的热力学稳定性。与形式体系分支相比，更侧重具体黑洞解、热力学量和可观测效应。

#### 黑洞熵与霍金辐射修正（n008 · 44 篇 · 增长 +1.04 · 被引中位数 4）

- 关键词：black、hole、entropy、horizon、hawking
- 上升词：`gravitational`、`effect`、`black`、`hole`
- 代表论文：Thermal and Optical Signatures of Einstein-Dyonic ModMax Black Holes with GUP and Plasma Modifications（2025 · 16 cites）— arXiv:2508.06725；Thermodynamics of Schwarzschild black hole surrounded by quintessence in gravity's rainbow（2022 · 27 cites）— arXiv:2209.00960；Exploring Quantum Corners: How Curved Momentum Space Shapes BTZ Black Holes（2026 · 0 cites）— arXiv:2607.23776
- 数据观察：边界信号与「球对称量子几何与凝聚态」：topic cosine 0.57; only 1/24 papers of the smaller side cite across

**Open problems**

1. GUP、彩虹函数与弯曲动量空间等不同修正方案的预言能否被同一类观测量区分：判定条件是在统一参数化下计算阴影半径、准正规模与热谱，找出能破除简并的观测量组合，并与 EHT/LIGO 数据比较。
2. 修正熵的微观计数能否对应某个具体量子引力态空间，而非仅对热力学公式做重定义：需要从 LQG 或 GFT 微观态计数独立导出相同的对数修正系数，若系数不能被微观模型复现则修正只是唯象重参数化。
3. 等离子体、quintessence 等环境效应与量子引力修正是否可分离：判定条件是对时延、阴影与热谱做联合贝叶斯拟合，检验参数后验是否出现不可分辨的方向，若后验高度相关则单一观测的“修正信号”不可信。

**思考**

节点以“给定度规加修正热力学”为标准流程，产出快、增长高（growth 1.045）、平均年龄 1.86 年，说明这是一个高度活跃但方法同质的领域。三篇代表工作分别用 GUP、彩虹函数与弯曲动量空间，都是对同一套热力学公式替换输入，因此结论对模型选择敏感。读者应注意区分“熵的修正”与“熵的微观解释”，后者才是量子引力的判据。

**与其它领域的交叉**

- **nonlinear electrodynamics**：ModMax 的电磁对偶与共形不变性改变黑洞解，从而同时改变热力学与光学观测量，为修正方案提供可计算的实验室。（证据：n008；arXiv:2508.06725）
- **black hole imaging and gravitational-wave astronomy**：阴影半径与准正规模的联合测量可把热力学参数转为强场观测约束，是区分修正模型的关键外部数据。（证据：n008；arXiv:2508.06725、arXiv:2607.23776）

*判断把握：初步，需要读原文确认*

#### 球对称量子几何与凝聚态（n009 · 24 篇 · 增长 +0.38 · 被引中位数 6.5）

- 关键词：spherically、effect、symmetric、geometric、field
- 上升词：`near`、`spacetime`、`group`、`horizon`
- 代表论文：At the Corner of Quantum and Gravity（2026 · 2 cites）— arXiv:2603.21941；Phantom-like dark energy from quantum gravity（2021 · 34 cites）— arXiv:2105.03751；Spherically-symmetric geometries in a matter reference frame as quantum gravity condensates（2023 · 5 cites）— arXiv:2305.18902
- 数据观察：被引中位数（6.5）明显高于全语料（5），本方向已有公认的基础工作；边界信号与「球对称量子几何与凝聚态」：topic cosine 0.57; only 1/24 papers of the smaller side cite across

**Open problems**

1. GFT 凝聚体的平均场流体力学在加入标量物质参考系后，是否给出正确的视界与面积：判定条件是计算凝聚态密度剖面并检验其与 Schwarzschild 类解的匹配，若视界位置对相互作用项敏感则该对应尚未确定。
2. corner proposal 的边界对称代数能否在 GFT 或自旋泡沫模型中显式实现并给出可计算的熵：需要构造离散边界上的 corner 荷、验证代数闭合，并与其面积律比较。
3. 幻影样暗能量是该框架的必然预言还是特定相互作用项的产物：判定条件是对 GFT 相互作用项做系统扫描，比较背景演化与 DESI/超新星约束，若仅在一小类项下出现加速则属模型选择效应。

**思考**

节点把“球对称”当作可计算的桥：一边是 GFT 凝聚体的平均场，一边是边界 corner 对称性。三篇代表工作显示两条子路线（凝聚体宇宙学与 corner 提议）尚未真正合流，关键词中 field/vacuum/condensate 权重高于 horizon，说明几何实现仍偏形式。增长率 0.375、平均年龄 2.67，是正在升温但仍小的方向；需注意此处的“凝聚体”指 GFT 平均场，不是凝聚态物质。

**与其它领域的交叉**

- **condensed matter (mean-field and hydrodynamics)**：平均场与流体力学技术可迁移到 GFT 凝聚体，用于提取有效宇宙学动力学；这是方法类比而非物理同一。（证据：n009；arXiv:2105.03751）
- **cosmology / dark energy surveys**：幻影样加速膨胀的预言可用超新星与 DESI 类数据直接检验，从而反向约束 GFT 相互作用项。（证据：n009；arXiv:2105.03751）

*判断把握：初步，需要读原文确认*

#### 洛伦兹破缺与量子引力能标（n010 · 11 篇 · 增长 +0.09 · 被引中位数 5）

- 关键词：source、ultraviolet、energy、gamma、scale
- 上升词：`general`、`consistent`、`framework`、`model`
- 代表论文：Bounding anisotropic Lorentz Invariance Violation from measurements of the effective energy scale of quantum gravity（2025 · 4 cites）— arXiv:2508.02883；First Combined Study on LIV from Observations of Energy-dependent Time Delays from Multiple-type Gamma-ray Sources -- Part I. Motivation, Method Description and Validation through Simulations of H.E.S.S., MAGIC and VERITAS Datasets（2022 · 33 cites）— arXiv:2201.02087；Lorentz Violation in Neutrino Oscillations using IceCube Atmospheric Neutrino Interferometry（2023 · 2 cites）— arXiv:2302.08998
- 数据观察：新近信号："general" used in 4 recent vs 1 earlier papers of this node

**Open problems**

1. 各向异性 LIV 参数的方向依赖是否被现有源样本的系统误差掩盖：判定条件是对多源（GRB、AGN、脉冲星）做联合拟合并扫描天球方向，给出与各向同性零假设的似然比，若方向信号不显著则只能给上限。
2. 光子时延与中微子振荡两类探针给出的能标能否统一到同一组有效算符：需要把 SME 系数在两套观测中联合约束并检验参数空间交集，若交集为空则至少一类探针的系统误差被低估。
3. 量子引力能标 E_QG 的“有效”定义是否依赖源内禀时延模型：判定条件是用不同内禀发射模型做贝叶斯模型比较，检验 E_QG 后验是否稳健，若后验随模型漂移则所报能标不应被当作基本常数。

**思考**

节点很小（11 篇）但方法论高度统一：把 LIV 写成修正色散关系，再用高能瞬变源的到达时间做约束。三篇代表工作分别覆盖各向异性光子传播、多台切伦科夫望远镜联合分析与 IceCube 中微子振荡，说明探针在扩展而理论框架仍以 SME 型参数化为主。中位引用 5、增长 0.091，属于“数据驱动、等待新源”的状态，结论强度主要受源样本量限制。

**与其它领域的交叉**

- **gamma-ray astronomy (Cherenkov telescopes)**：切伦科夫望远镜的能标与时间分辨直接决定 LIV 时延约束的灵敏度，是当前最强的光子探针。（证据：n010；arXiv:2201.02087、arXiv:2508.02883）
- **neutrino astronomy (IceCube)**：中微子振荡对 LIV 的敏感性与光子时延互补，可在不同粒子扇区检验同一组普适参数。（证据：n010；arXiv:2302.08998）

*判断把握：有语料支撑*

### 2.3 量子引力时间与关系动力学（n011 · 60 篇 · 增长 -0.10）

该簇是量子引力形式化与时间/关系问题的上位簇，覆盖正则量子化、Page-Wootters形式、路径积分、关系动力学和群场论应用。它讨论无背景条件下时间如何定义、量子参考系与概率解释，以及暴胀量子修正等形式化议题。其子簇分别深入正则时间问题、量子参考系与相对概率、暴胀对数重求和。

#### 正则量子引力时间演化（n012 · 28 篇 · 增长 -0.14 · 被引中位数 4.5）

- 关键词：understanding、time、relativity、problem、canonical
- 上升词：`example`、`instead`、`momentum`、`spacetime`
- 代表论文：Time Evolution in Canonical Quantum Gravity is Trivial（2024 · 0 cites）— arXiv:2405.08895；The Entropic Dynamics of Relativistic Quantum Fields in Curved Space-time（2021 · 2 cites）— arXiv:2105.07042；The problem of time: a path integral view（2026 · 1 cites）— arXiv:2605.17935
- 数据观察：篇数在收缩（-0.14），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；边界信号与「正则量子引力时间演化」：topic cosine 0.41; only 0/28 papers of the smaller side cite across

**Open problems**

1. “正则量子引力时间演化是平凡的”这一结论是否依赖扩展相空间的具体选择（即是否只是规范重新表述）：判定条件是在两种不同的扩展变量下分别构造物理内积并比较预言，若给出可观测差异则“平凡性”不是普适结论。
2. 路径积分表述中时间涌现的判据能否给出定量预言（退相干速率、经典极限的时间尺度）：需要构造可解模型并计算其与 Wheeler-DeWitt 解的重叠，若重叠在某一极限下呈指数局域化则支持时间涌现的图像。
3. 熵动力学推导的弯曲时空场论是否与标准 QFT 的 Hadamard 条件相容：判定条件是检查其两点函数的奇点结构与重正化可行性，若不满足 Hadamard 条件则该推导不能复现已知的半经典结果。

**思考**

节点围绕“时间问题”组织，但三篇代表给出的解法方向相反：一篇主张正则演化平凡并转向协变扩展相空间，一篇从信息/熵动力学重建场论，一篇用路径积分说明时间如何涌现。共同点是都把“时间”当作待解释项而非背景，因此很难用单一判据比较优劣。增长为负、中位引用 4.5，说明这是概念密集但共识稀薄的区域，读者应先明确各方案对“时间”的操作性定义。

**与其它领域的交叉**

- **quantum information / open quantum systems**：退相干与经典化判据可用来量化“时间涌现”的不可逆性，把哲学式的时问题转为可计算的开放系统参数。（证据：n012；arXiv:2605.17935、arXiv:2105.07042）
- **information theory / entropic inference**：把物理定律视为信息处理规则的熵动力学，可迁移为重建弯曲时空量子场论的一种独立推导路径。（证据：n012；arXiv:2105.07042）

*判断把握：初步，需要读原文确认*

#### 量子参考系与相对概率（n013 · 25 篇 · 增长 -0.04 · 被引中位数 3.5）

- 关键词：probability、notion、reference、classical、wootter
- 上升词：`framework`、`functional`、`relative`、`clock`
- 代表论文：Perspective-neutral approach to quantum frame covariance for general symmetry groups（2021 · 118 cites）— arXiv:2110.13824；Quantum Mechanics Relative to a Quantum Reference System: a Relative State Approach（2025 · 1 cites）— arXiv:2510.17513；Relational dynamics and Page-Wootters formalism in group field theory（2024 · 13 cites）— arXiv:2407.03432
- 数据观察：篇数在收缩（-0.04），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断；新近信号："framework" used in 6 recent vs 3 earlier papers of this node

**Open problems**

1. Page-Wootters 形式下由时钟条件概率定义的“相对概率”，是否在不同时钟选择之间通过某个显式变换相联系而不是仅仅依赖时钟：判定条件是证明任意两个时钟给出的条件概率满足一个封闭的变换公式，或构造出反例说明其不等价。
2. perspective-neutral 框架对非紧、非幺模群的推广能否覆盖 GFT 与引力系统的实际约束代数：需要在该群上构造量子坐标变换并验证内积与约束面不变性，若推广失败则说明该框架的适用范围比声称的窄。
3. 相对态表述与标准量子力学是否存在可观测差异：判定条件是设计一个含量子参考系纠缠的干涉或测量方案，计算其统计量并与绝对参考系预言比较，若差异不可观测则相对性只是表述选择。

**思考**

节点把“概率相对于什么”作为核心问题，Page-Wootters 与 perspective-neutral 两种形式化是主要工具。三篇代表工作从一般幺模李群、相对态、GFT 关系动力学三个层次切入，跨度大但共享“消除外部参照”的动机。上升词中 clock/constraint/relative 上升，说明重心正从抽象框架转向具体约束系统与时钟选择的可操作问题。

**与其它领域的交叉**

- **quantum foundations / relational quantum mechanics**：相对态与透视中性框架共享量子参考系协变性的数学结构，可把基础讨论中的“相对性”转成可证明的协变性定理。（证据：n013；arXiv:2110.13824、arXiv:2510.17513）
- **group field theory cosmology**：Page-Wootters 关系动力学可直接用于无背景 GFT 中对“时间”的操作性定义，使参考系问题落到具体模型。（证据：n013、n009；arXiv:2407.03432）

*判断把握：有语料支撑*

#### 暴胀量子引力对数重求和（n014 · 7 篇 · 增长 -0.14 · 被引中位数 16）

- 关键词：variant、renormalization、logarithm、starobinsky、independence
- 代表论文：Resummations for Inflationary Quantum Gravity（2025 · 13 cites）— arXiv:2501.05077；Leading Logarithm Quantum Gravity（2024 · 24 cites）— arXiv:2409.12003；Summing Inflationary Logarithms in Nonlinear Sigma Models（2021 · 41 cites）— arXiv:2110.08715
- 数据观察：篇数在收缩（-0.14），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断

**Open problems**

1. 长期对数重求和后的结果是否给出与标准微扰论不同的可观测预言（谱指数跑动、张量谱形状）：判定条件是计算重求和后的功率谱并与 CMB 数据比较，若差异落在测量精度之外则该效应可被检验。
2. Starobinsky 随机形式与重整化群重求和的“变体”在一般单场/多场暴胀中是否定义唯一：需要检验不同窗口函数与噪声方案下结果对方案的依赖是否小于观测精度，若不然则重求和预言不可证伪。
3. de Sitter 红外对数在非微扰层面是指示引力子凝聚还是强耦合突破：判定条件是把重求和结果与 dS/CFT、大 N 或部分求和结果比较，若在强耦合区不收敛则微扰重求和不足以定义理论。

**思考**

节点非常小（7 篇）但内聚度最高（cohesion 0.479、silhouette 0.068），说明这几乎是一条作者群高度重叠的技术路线。三篇代表工作共享同一策略：先用非线性 sigma 模型做无规范问题的试验场，再套回引力。关键风险是重求和结果对方案（variant）的依赖，因此“variant”成为最高权重关键词，也是判断该方向能否给出硬预言的关键。

**与其它领域的交叉**

- **cosmology / CMB observables**：重求和后的谱指数与张量比可直接对照 CMB 与 BICEP/Keck 约束，把技术性重求和转为可检验的宇宙学预言。（证据：n014；arXiv:2501.05077、arXiv:2409.12003）
- **renormalization group and stochastic formalism**：随机形式与 RG 的重求和技术被迁移到暴胀期间的引力子持续产生问题，是该方法跨域移植的核心。（证据：n014；arXiv:2501.05077、arXiv:2110.08715）

*判断把握：初步，需要读原文确认*

## 3. 结构信号

- **黑洞熵与霍金辐射修正 ↔ 球对称量子几何与凝聚态**（score 0.49）：topic cosine 0.57; only 1/24 papers of the smaller side cite across
- **非交换几何量子引力模型 ↔ Weyl共形引力的BRST量子化**（score 0.47）：topic cosine 0.47; only 0/29 papers of the smaller side cite across
- **宇宙学微扰与有效量子引力 ↔ 非交换几何量子引力模型**（score 0.44）：topic cosine 0.5; only 1/29 papers of the smaller side cite across
- **边界CFT与全息对偶 ↔ 正则量子引力时间演化**（score 0.41）：topic cosine 0.41; only 0/28 papers of the smaller side cite across

这些信号只是候选：质心余弦会把共享 `model/data/analysis` 的异构论文拉近，读代表论文后才能判断是否真有方法迁移空间。

## 4. 阅读路径

- **量子引力形式体系**：「边界CFT与全息对偶」起步读 arXiv:2507.12696；「宇宙学微扰与有效量子引力」起步读 arXiv:2212.13077
- **黑洞视界与量子修正**：「黑洞熵与霍金辐射修正」起步读 arXiv:2508.06725；「球对称量子几何与凝聚态」起步读 arXiv:2603.21941
- **量子引力时间与关系动力学**：「正则量子引力时间演化」起步读 arXiv:2405.08895；「量子参考系与相对概率」起步读 arXiv:2110.13824

## 5. 方法与局限

- 检索：概念组之间 AND、组内同义写法用 `|`；语料先按 arXiv 编号排序再向量化，因此同一语料两次离线重建的树完全相同。
- 结构：TF-IDF（标题加权）+ 球面 k-means，簇数由体量驱动；每个节点给出关键词、上升词、代表论文与年度分布。
- 引用：INSPIRE 参考列表解析为语料内边；覆盖不足时引用层自动关闭，不输出边界信号。
- 判读：open problems / 思考 / 交叉由模型写成，属于判断而非测量；每条都标了把握程度，读之前先看数据观察。

- 本地数据库：`atlas.db`（SQLite，FTS5 全文索引），可用 `field_atlas_query` 直接查。

## 6. 复现

```text
node plugin/scripts/atlas-cli.ts build --field "formalized quantum gravity" --concepts "quantum gravity,formalization|formalisation|formalized|formalised|formal verification|proof assistant|automated theorem proving|Lean|Coq|Isabelle" --from 2021-01-01 --to 2026-12-08 --out <dir> --max 300 --offline
node plugin/scripts/atlas-cli.ts label --atlas <dir> --labels labels-input.json
node plugin/scripts/atlas-cli.ts directions --atlas <dir> --input directions-input.json
node plugin/scripts/atlas-cli.ts verify --atlas <dir> --online
```
