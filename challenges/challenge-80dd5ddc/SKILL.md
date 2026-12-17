---
name: versioned-research-library-qa
description: "科研知识库问答与资料管理 Skill：盘点多文件科研资料，维护目录/元数据/版本关系，识别重复副本与别名，处理权限与不可读文件，重建可检索索引，并对问题给出逐条落到文件、版本、段落/页码的可核验回答；证据不足、版本冲突、证据矛盾或权限受限时分级提示并说明缺什么。触发词：科研知识库、资料管理、整理文件、版本关系、多文件检索、来源引用、证据回链、段落引用、不确定性、重复文件、元数据、权限、索引恢复、research library QA、source-linked question answering、citation trace、versioned knowledge base。"
---

# Versioned Research Library QA (with version + paragraph citations)

把一个真实的多文件科研资料库变成**可盘点、可检索、可回链、可复核**的问答结果。核心不是多写字，而是：

1. 每个关键论断都能落到**具体文件 + 具体版本（或 SHA-256）+ 具体段落/页码/行号**；
2. 资料库确实没有依据时，明确说 `not_found` / `insufficient_evidence` 并说明缺什么；
3. 换一个人拿着 `/app/output` 中的清单、哈希、索引和操作记录，可以复跑并核对；
4. 权限受限、文件损坏、空文件、重复副本、版本冲突、证据矛盾不被静默掩盖。

## 0. 适用范围与边界

**适用**：科研文件/资料的盘点、目录与元数据整理、重复与别名识别、版本关系维护、多文件检索、带来源引用的问答、证据回链、不确定性提示、既有索引/目录的审计与恢复重建。

**不适用**：数值模拟复现、论文翻译润色、纯 PDF 版面还原（可用本 Skill 的文本抽取作为下游，但不要声称做了视觉级解析）。本 Skill 不绕过权限、不补造缺失文件、不编造引用或数值。

**输入**（评测运行时）：`/input/case.json`、`/input/task.md`、材料文件（PDF/DOCX/XLSX/PPTX/Markdown/TXT/CSV/JSON 等）；若提供 `environment/resources.yaml`，读取其中声明的工具与边界。
**工作区**：`/app/work`。**最终产物**：`/app/output/`，主结果 `/app/output/result.json`，其中必须包含原 `case_id` 与 `case.json` 的**全部 `output_contract` 字段**。

## 1. 快速流程（先落盘，再核验）

```bash
SKILL_DIR=/skills/weekly-skill
python3 "$SKILL_DIR/scripts/kb_repair.py" start \
  --case /input/case.json --root /input --work /app/work --out /app/output
```

`start` 是确定性的，立即写出可提交的部分结果（`status=partial`）：文件清单与 SHA-256、目录树、权限记录、元数据与来源、重复/别名组、版本图谱、已有索引审计与备份、SQLite 检索索引、逐问题抽取式草稿、操作/恢复日志、`/app/work/brief.md`、`/app/work/answers_template.json`。

之后按顺序做：

1. **读任务和实际材料**：读 `/input/task.md`、`/input/case.json`、`environment/resources.yaml`（若存在）和 `/app/work/brief.md`。以实际文件内容与题面规则为准，不能只凭文件名标签推断内容。检查 `brief.md` 中的 `Output contract fields` 与 `Issues to handle`。
2. **执行题面明确要求的操作**：如目录整理、版本裁定、重复合并、权限处理、索引修复等。文件整理可用 `organize`；外部 OCR/渲染工具得到的文本可用 `ingest-text` 回填；其余操作写入 `answers.json` 的 `operations` / `recovery_actions`。
3. **核验/补充回答**：对每个问题用 `ask` 或 `search` 查证据；自动草稿只是起点。逐条核对原文、版本状态、引用定位与引文是否逐字一致。
4. **写 `/app/work/answers.json`**（只需覆盖要改的问题；未覆盖的自动草稿保留）。格式见第 3 节与 `references/evidence-and-qa.md`。
5. **装配与自检**：

```bash
python3 "$SKILL_DIR/scripts/kb_repair.py" finalize \
  --case /input/case.json --work /app/work --out /app/output
python3 "$SKILL_DIR/scripts/check_result_contract.py" \
  --case /input/case.json --result /app/output/result.json --check-files
```

`check_result_contract.py` 退出码：`0` 无错误（可有 warning），`2` 有错误需修复，`3` 输入缺失。**errors 必须清零**；无法修复时保持诚实的 `partial`/`failed` 并在 `status_reason`、`uncertainty` 写清边界。

## 2. 关键命令

```bash
# 查看文档列表或某个文档的元数据与已抽取段落
python3 "$SKILL_DIR/scripts/kb_repair.py" show --work /app/work [--doc-id D001]

# 全文检索（返回精确坐标引文；默认不混入派生元数据记录）
python3 "$SKILL_DIR/scripts/kb_repair.py" search \
  --db /app/output/search_index.sqlite --query "your query" --topk 8

# 对单个问题生成可核验证据包（自动判断 answered / conflict / not_found / permission_denied 等）
python3 "$SKILL_DIR/scripts/kb_repair.py" ask \
  --db /app/output/search_index.sqlite --question "your question"

# 查看 case.json 的 output_contract 及当前映射/缺口
python3 "$SKILL_DIR/scripts/kb_repair.py" contract \
  --case /input/case.json --result /app/output/result.json

# 若 PDF 无文字层/扫描件，用环境 OCR/渲染工具得到文本后回填并重建索引
python3 "$SKILL_DIR/scripts/kb_repair.py" ingest-text \
  --work /app/work --out /app/output --doc-id D001 \
  --text-file /app/work/ocr_D001.txt --page 1 --section "Recovered OCR"

# 若题面要求把资料按目录/版本/别名实际归档一份副本（原输入保持不变）
python3 "$SKILL_DIR/scripts/kb_repair.py" organize --work /app/work --out /app/output
```

## 3. `/app/work/answers.json` 格式

最小字段：

```json
{
  "status": "success_with_warnings",
  "status_reason": "All questions answered from verified citations; one restricted file documented.",
  "answers": [
    {
      "id": "Q1",
      "question": "…",
      "status": "answered",
      "confidence": "high",
      "answer": "The current protocol uses 144 wells [C1].",
      "claims": [
        {
          "claim_id": "CL1",
          "text": "The main assay uses a sample size of 144 wells.",
          "citations": [
            {
              "doc_id": "D007",
              "path": "library/protocol_v2.md",
              "version": "v2",
              "version_status": "current",
              "locator": "library/protocol_v2.md :: Assay Protocol v2.0 > 1. Sample preparation ¶3 L11",
              "quote": "The main assay uses a sample size of 144 wells."
            }
          ]
        }
      ],
      "missing_evidence": []
    }
  ],
  "contract_fields": {"unmapped_contract_key": "…"},
  "operations": [
    {"op": "manual_review", "target": "Q1", "status": "ok", "details": {"note": "…"}}
  ],
  "recovery_actions": [],
  "uncertainty": [],
  "conflicts": [],
  "searches": []
}
```

要点：
- `doc_id`、`path`、`sha256`、`version`、`locator`、`quote` 越完整越好；`finalize` 会从实际清单自动补齐缺失的 `sha256`/坐标并把引文与原文比对。**不要手写与原文不一致的引文**。
- `quote` 必须是该文件已抽取段落（或派生元数据记录）中的逐字文本（允许空白归一化）。
- 一个 `claim` 至少一个 `citation`；关键论断逐条对应。
- 自动草稿可直接在 `/app/work/answers_template.json` 基础上修改。若不写 `answers.json`，`finalize` 使用自动草稿并重新核验。
- 若题面要求额外的 `output_contract` 字段而自动映射不到，在 `answers.json` 的 `contract_fields` 中按原字段名填入真实值；不要留空装完成。

## 4. 回答状态与不确定性（必须如实）

| status | 何时使用 |
|---|---|
| `answered` | 有直接、当前版本、可核验的引文支持，回答完整 |
| `answered_with_caveat` | 有相关证据但覆盖不完整/置信度低，需要提醒 |
| `answered_with_version_caveat` | 只有已被替代/草稿版本支持，当前版本没有依据 |
| `conflicting_evidence` | 两个当前可读来源给出相似句式但数值/极性矛盾；**两边都列**，不私自裁决 |
| `insufficient_evidence` | 只有弱相关片段，不足以支持结论 |
| `not_found` | 可读资料库中没有依据；`missing_evidence` 写明缺什么 |
| `permission_denied` | 可能相关的文件权限受限；**不绕过权限**，说明哪些文件被跳过 |
| `unreadable` | 文件损坏、空文件、无文本层等；说明已尝试的恢复方式 |

规则：
- **不把未完成写成完成**：`success` 仅在全部问题/字段完成且无未决警告时使用；有已记录的限制用 `success_with_warnings`；关键字段/引文未完成用 `partial`；找不到任何可读材料用 `failed`/`unable`。
- **版本优先**：命中 `superseded` 或 `draft` 时优先检查是否有 `current` 版本；若只有旧版支持，标 `answered_with_version_caveat`，不要把旧版数值当作现行结论。
- **重复不是版本**：字节相同的副本是 `duplicate_of`/别名，继承 canonical 的版本状态；不要为副本生成伪版本边。
- **权限**：POSIX 无读位、`os.access` 失败、父目录无搜索位、symlink 逃出输入根等都视为受限；只可引用机器生成的访问元数据记录（`derived_permission`），不可读取或引用受限文件正文。
- **证据矛盾**：数值或否定极性矛盾时标 `conflicting_evidence`，保留双方引文，不要取平均或择一。

## 5. 版本、权限、恢复与索引规则

详见 `references/version-permissions-recovery.md`。核心：
- 版本状态来源优先级：显式元数据字段/管理版本说明（逐句证据） > 文件名版本号/日期推断（标 `inferred` 并进入 `uncertainty`）。
- 管理版本说明可写 `X supersedes Y`、`Y is superseded by X`、`X 替代 Y`、`Y 被 X 替代`、`current version is X` 等；脚本会记录原文引文。
- 精确重复用 SHA-256；近重复用 5-shingle Jaccard（≥0.82 记 near duplicate）；别名用规范化文件名/标题与 sidecar `alias` 字段。
- 已有索引/目录会先备份到 `/app/work/backups/`，再审计（悬挂引用、未索引文件、哈希不匹配、重复条目）并从当前可读源文件重建 `/app/output/search_index.sqlite`。
- 编码回退、OCR 回退、空文件/损坏文件、缺失声明材料都写入 `recovery_log.json` 与 `operations_log.jsonl`。

## 6. 预算与降级（64 model calls / 900 s / 16384 tokens）

- 第 1 步永远先跑 `start`，保证任何时刻 `/app/output/result.json` 有诚实的部分结果。
- 不要逐个打开所有文件；先读 `brief.md`，只对高影响文档或问题用 `show`/`search`/`ask` 核验。
- 自动草稿可用时优先修正错误/缺证问题，不要把预算耗在重写全部答案。
- 接近预算上限：停止扩展，运行 `finalize` 与 `check_result_contract.py`，保留 `partial` 并写清未完成边界。
- 详细异常表见 `references/edge-cases.md`。

## 7. 资源清单与依赖

- `scripts/kb_repair.py`：主命令（start/finalize/search/ask/show/contract/organize/ingest-text）。
- `scripts/kb_core.py`：发现输入、权限检查、PDF/DOCX/XLSX/PPTX/文本抽取、元数据与版本说明解析。
- `scripts/kb_index.py`：重复/别名/版本分析、分块、SQLite 索引、BM25 检索、派生元数据事实、冲突检测与草稿回答。
- `scripts/kb_contract.py`：解析 `output_contract`（dict/list/fields/JSON-Schema）并回填字段。
- `scripts/check_result_contract.py`：独立的输出契约、引文与产物自检。
- `references/*.md`：契约、证据、版本/权限/恢复与异常细则。
- `assets/minimal-demo/`：**合成示意**输入与示意输出说明，不是正式案例答案。

依赖：Python ≥3.8 标准库（`sqlite3`，FTS5 可选）；可选外部工具：`pdftotext`/`pdfinfo`（Poppler）、`tesseract`/`pdftoppm`（OCR）、`antiword`/`catdoc`/`pandoc`/`libreoffice`（旧 Office 转换）。工具缺失时明确记录并降级，不假装解析成功。

## 8. 最小调用示例（示意，非正式答案）

```bash
python3 /skills/weekly-skill/scripts/kb_repair.py start \
  --case /skills/weekly-skill/assets/minimal-demo/case.json \
  --root /skills/weekly-skill/assets/minimal-demo \
  --work /tmp/kb-demo-work --out /tmp/kb-demo-out
python3 /skills/weekly-skill/scripts/kb_repair.py finalize \
  --case /skills/weekly-skill/assets/minimal-demo/case.json \
  --work /tmp/kb-demo-work --out /tmp/kb-demo-out
python3 /skills/weekly-skill/scripts/check_result_contract.py \
  --case /skills/weekly-skill/assets/minimal-demo/case.json \
  --result /tmp/kb-demo-out/result.json --check-files
```

示意输出要点：`protocol_v2.md` 与 `archive/protocol_v2_copy.md` 哈希相同被识别为重复别名；`protocol_v2.md` 替代 `protocol_v1.md`；两个验证文档数值冲突被标 `conflicting_evidence`；缺少依据的问题返回 `not_found`；空文件如实跳过；损坏 Office/PDF 等异常在开发测试中也会被标记并跳过。详见 `assets/minimal-demo/DEMO.md`。

**正式案例禁止复用示例内容；必须读取实际输入并重新生成结果。**