# 科研知识库问答：带版本和段落引用的资料管理与问答 Skill

## 好任务：解决什么真实问题，为什么值得做

科研团队的资料库往往不是"一个文件"，而是多格式文件、重复副本、别名、历史版本、行政版本说明、元数据登记表和权限限制的混合体。一个常见失败是：回答看起来通顺，但引用指向已淘汰版本、重复副本或错误段落；更糟的是，资料库里根本没有依据时仍然编造答案。这样的结果无法进入真实科研流程，因为读者无法判断"这句话出自哪份文件的哪个版本、哪一段"，也无法知道知识库里缺什么。

本题要求把这一高频任务做成可重复、可核验的 Skill：盘点多文件资料，维护目录/元数据/版本关系，识别重复与别名，处理权限与不可读文件，重建可检索索引，并在回答中把每个关键论断落到具体文件、SHA-256、版本状态与段落/页码；无依据、版本冲突、证据矛盾、权限受限时明确说明缺什么、为什么不能回答。

## 好作品：方案怎么用、关键流程、输入输出与适用条件

本作品是 `versioned-research-library-qa` Skill，主体为 `SKILL.md` 和 5 个纯标准库 Python 脚本，可被 Agent 直接调用，无第三方 Python 依赖。工作流固定为：

1. **`kb_repair.py start`**：只读扫描 `/input`（`case.json`、`task.md`、材料文件），计算 SHA-256 与权限，抽取 PDF/DOCX/XLSX/PPTX/Markdown/TXT/CSV/JSON 等文本，合并 sidecar 元数据与 `case.json` 记录，生成目录树、元数据、重复/别名组、版本图谱、索引审计与备份、SQLite 检索索引（含分块与位置坐标）、操作/恢复日志、逐问题抽取式草稿和 `/app/work/brief.md`。`start` 立即写出诚实的 `partial` 版 `result.json`。
2. **Agent 复核**：读 `brief.md`/`task.md`/实际文件，用 `search`、`ask`、`show` 定位证据，按题面执行额外操作（如 `organize` 归档副本、`ingest-text` 回填外部 OCR 文本），把核验后的答案、引文与契约字段写入 `/app/work/answers.json`。
3. **`kb_repair.py finalize`**：合并答案，逐条核验引文（文件存在、SHA-256 匹配、引文逐字出现在抽取段落/派生记录中、定位可解析），装配 `/app/output/result.json`，回填 `case.json` 的全部 `output_contract` 字段（支持 dict/list/fields/JSON-Schema 形状），写出 `inventory.json`、`metadata.json`/`metadata.csv`、`duplicates.json`、`version_graph.json`、`permissions.json`、`evidence_index.json`、`search_index.sqlite`、`operations_log.jsonl`、`recovery_log.json`、`REPORT.md`、`run_manifest.json`。
4. **`check_result_contract.py`**：独立检查 `case_id`、契约字段、状态、答案覆盖、引文自洽与产物文件存在性；有错误时 `finalize` 自动把 `success*` 降级为 `partial`，防止把未完成写成完成。

**输入**：`/input/case.json`、`/input/task.md`、实际材料文件与可选 `environment/resources.yaml`。
**输出**：`/app/output/result.json`（含 `case_id` 与全部契约字段、每个答案的 `status/claims/citations/missing_evidence`、清单/元数据/版本/权限/恢复/操作证据）及上述配套机读产物。
**适用条件**：多文件科研资料库的整理、检索与带引用问答；包含重复/版本/权限/不可读/冲突/索引修复等场景。
**边界与不适用**：不进行数值模拟复现、论文翻译润色或视觉级 PDF 版面重建；不绕过权限；不补造缺失文件、数值或引用；外部 OCR 文本必须标注低置信度并记录来源。
**异常处理**：空文件、损坏 ZIP/Office/PDF、无文本层、编码回退、受限文件、逃逸 symlink、缺失材料、元数据冲突、多个 current 版本均有明确状态与恢复记录；工具缺失时如实降级。
## 好效果：有无对比与本地验证（非官方评分）

平台会在固定案例上统一运行基础 Agent 与加载本 Skill 的 Agent，并生成正式对照与评分；本题作品不自行编造或声明官方分数。相对基础 Agent 的可核验改进点在于：

- **引用可核验**：回答自动带有 `doc_id + rel_path + sha256 + version + version_status + locator + verbatim quote + quote_sha256`，`finalize` 逐条回查；篡改引文会被判为无效并把结果降级为 `partial`。
- **版本/重复不混淆**：以 SHA-256 识别重复副本、从管理版本说明与元数据抽取 `supersedes` 边；重复副本继承 canonical 状态，不生成伪版本边；旧版/草稿证据会触发 `answered_with_version_caveat`。
- **证据矛盾显式化**：对相似句式的不同数值或否定极性做保守冲突检测，返回 `conflicting_evidence` 并保留双方引文，而不是择一或编造调停。
- **缺证/权限敢说没有**：对无依据问题返回 `not_found`/`insufficient_evidence` 并写明缺什么；受限/不可读文件不被读取或引用正文，问题返回 `permission_denied`/`unreadable` 并列出障碍文件。
- **可恢复、可复核**：原输入不被修改；已有索引先备份后审计并重建；每次扫描/抽取/合并/索引/核验都有操作日志、恢复日志、库摘要与输出清单哈希。

**本地合成验证记录**（仅为开发自测，不是正式案例答案或官方成绩）：

- Synthetic demo suite (duplicates, version notes, CSV metadata, conflicting validation notes, empty file, defective catalog, 8 questions): `start` + `finalize` + `check_result_contract.py --check-files` passed; 8/8 questions covered; all citations valid; duplicate/alias groups, explicit version edge, `conflicting_evidence`, `not_found` and empty-file skip were produced. Corrupt Office/ZIP handling was additionally verified in development tests (marked and skipped, no fabrication).
- 合成 PDF + DOCX + XLSX + PPTX + Markdown 五格式测试：5/5 文档成功抽取，7/7 引文有效，契约检查通过。
- 权限与 OCR 路径测试：受限文档正文不可读时仅允许引用 `derived_permission` 元数据，伪造正文引文被拒绝；`ingest-text` 回填 OCR 文本后可重新检索并核验。

## 运行依赖与文件

- Python >= 3.8 标准库（`sqlite3`，FTS5 可选）。
- 可选外部工具：`pdftotext`/`pdfinfo`、`pdftoppm`+`tesseract`、`antiword`/`catdoc`/`pandoc`/`libreoffice`；缺失时记录限制并降级。
- 主要文件：`SKILL.md`、`scripts/kb_repair.py`、`scripts/kb_core.py`、`scripts/kb_index.py`、`scripts/kb_contract.py`、`scripts/check_result_contract.py`、`references/*.md`、`assets/minimal-demo/`。
- Public GitHub work link: https://github.com/XwDun/field-atlas/tree/main/challenges/challenge-80dd5ddc (also recorded in `GITHUB_URL.txt`).
- 本提交包不含任何账号凭证或 API Key，也不含预制正式答案。

## 本次改进（相对上一版）

- **引文坐标权威化**：`finalize` 现在以实际匹配段落为准重算 `locator/section/page/paragraph/line_start/line_end/char_start/char_end`，并以清单为准校正 `version/version_status/sha256`；Agent 若提供错误坐标或版本，会被纠正并在 `supplied_coordinates` / `supplied_version_values` 中留痕，而不是把错误定位写进结果。
- **契约解析增强**：修复 `output_contract` 为 JSON Schema（`type` / `title` / `required` / `properties`）时把 `type` 误当字段的问题；继续支持 list / dict / `fields` / 嵌套模板。
- **权限与路径边界增强**：POSIX 下同时检查文件读位与父目录 execute/search 位；symlink containment 使用组件级 `commonpath`，避免 `/input2` 前缀绕过；逃逸/断链 symlink 仍只记录、不读取。
- **检索与派生事实增强**：新增索引审计/恢复摘要派生记录；恢复/索引类问题走专门 intent；综合类问题最多保留 3 条相关引文；`derived_*` 记录不再被错误加上表头前缀。
- **文档同步**：最小示例仅保留纯文本 fixture，所有示例输出均标明为合成示意。

## 合成消融对照（仅本地示意，非官方成绩）

在 `assets/minimal-demo` 的 8 个合成问题上做了一次可复现的本地消融：朴素基线只取普通正文分块的 top-1 片段，不启用版本状态、重复/别名、派生元数据与冲突检测；本 Skill 启用完整流程。

| 指标 | 朴素 top-1 基线 | 本 Skill |
|---|---|---|
| 8 问中给出完整/部分正确答案 | 2/8（Q1 正确；Q2 仅命中 current 未说明 supersedes） | 8/8（Q1/Q2/Q5/Q6/Q7/Q8 answered，Q3 conflicting_evidence，Q4 not_found） |
| 证据冲突检出 | 0/1（Q3 只取 73.5%，漏掉 68.0%） | 1/1（保留双方引文） |
| 派生元数据/权限/清单/版本综合问答 | 未覆盖 Q5-Q8 | 覆盖 Q5-Q8 |
| 引文逐字校验 | 未做结构化引文校验 | 13/13 引文通过（demo 最终结果） |

该对照只说明本 Skill 在合成示例上的机制有效性，不冒充官方 3 案例评分；官方对照由平台统一生成。