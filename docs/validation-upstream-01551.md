# pstack 0.15.51 同步验收记录：/no-prose 与技能目录路由

日期：2026-12-06。记录 `pi-pstack` 追平上游 `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`（pstack `0.15.51`）时的 `/no-prose` 注册与路由工作。本文件只记录已实际运行的检查，不改 `package.json` 版本号，也不发布。

## 1. 范围与上游依据

本卡只做 0.15.51 的 `/no-prose` 路由与 override 映射。除下表列出的其他卡边界外，本卡会更新 `docs/port-map.json` 与 `docs/skill-audit.md` 中 `no-prose`、`poteto-help` 两个条目；`statechart` 条目与其余文档不在本卡范围。

| 上游变更 | 归属 | 本文状态 |
| --- | --- | --- |
| `statechart` Lean 4 实现、测试、语料与 `SKILL.md` 重写 | 卡 1 归档，卡 2 执行边界 | 未改；生成正文保留上游，入口与 `mise` 安装句仍由卡 2 处理 |
| `poteto-mode/playbooks/eval.md` 新控制项 | 卡 4 | 未改 |
| `docs/sources.md`、`CHANGELOG`、`fidelity.md`、README 计数、`migration-plan` | 卡 5 | 未改 |

上游 0.15.51 对 `poteto-help` 的改动共 5 行（`SKILL.md` +3/−1、`references/recipes.md` +2），本卡全部落地，见第 3 节。

## 2. `/no-prose` 的 Pi 宿主适配

上游正文只含两处 Cursor 路径，工程方法与技能引用写法本身可跨宿主复用，因此沿用 `inherit-body`，只做这两处定点替换：

- 替换文件：`adapters/pi/no-prose/skill-replacements.json`，2 条，每条带 `reason`。
- 生成器：`scripts/generate-pi-resources.mjs` 的正文替换原先硬限制为 `statechart`；改为 `HOST_REPLACEMENT_SOURCES` 白名单（`statechart`、`no-prose`），其余源仍拒绝，每条 `from` 必须命中否则报 `Stale host replacement`。
- 路径映射与 [Pi 适配层](../adapters/pi/harness.md) 一致：`.cursor/rules/**` 与 `CLAUDE.md` → `AGENTS.md` / `CLAUDE.md` / `.pi/APPEND_SYSTEM.md`；`.cursor/skills/**` → `.pi/skills/**`（用户级为 `~/.pi/agent/skills/**`）。第 1 节的清单同时列出项目级与用户级两个技能目录；默认范围仍只是仓库根，用户级目录只在调用方把它纳入范围时出现。Pi 没有 path-scoped rules，因此“路径作用域规则”改为 `.pi/skills/<name>/SKILL.md` 按需技能。
- 其余正文（含 `**principle-encode-lessons-in-structure**`、`**poteto-mode**` 与 Eval playbook 相对链接）保持上游逐字不变；本包其他生成技能同样用 `**name** skill` 指向已安装技能。

未改动的上游工程内容：分类三分法、先编码后删文、运行期/安全规则保护、盲目消融的三条件与 3 次重复、预注册剪枝规则、transcript 泄漏审计、跨厂商评审与顺序配平、报告字段。

## 3. 路由落地

- `poteto-help` 技能表：新增 `/no-prose` 行；`/statechart` 行改为上游 0.15.51 的 TLA+ 与 Lean 4 描述。
- `poteto-help` close calls：新增 `/correct` 与 `/no-prose` 的对比句。
- `poteto-help/references/recipes.md`：Understand 增 `/skill:reframe`，Review and ship 增 `/skill:no-prose`，沿用本包 `/skill:` 写法。
- 索引记录：`docs/port-map.json` 的 `no-prose` 与 `poteto-help` 条目、`docs/skill-audit.md` 对应两行同步更新，理由文本逐字一致（`check-package` 强制）。
- 卡 1 的 `4f336b2` 先把 `poteto-help` 两行收窄为“归档已更新、已安装索引待 T3 同步”；本卡在其措辞上改成实际已同步的内容（`/no-prose` 行、`/correct` 对比、`/statechart` 行、recipes 的 `/reframe` 与 `/no-prose`）。`port-map` 只动 `no-prose` 与 `poteto-help` 两个条目，`statechart` 条目留给卡 2。

## 4. 可复现检查

在仓库根目录执行：

```bash
npm ci
npm test
npm run check:generate
node scripts/check-package.mjs
```

实际结果见第 5 节；`check:fidelity` 仍因卡 4 的 `eval.md`（52.17%）单独为红，按分工不在本卡处理。

## 5. 实测结果

- `npm test`：37/37 通过，0 失败，0 超时（`scripts/run-checks.mjs --plan test`）。
- `npm run check:generate`：`{"status":"passed","checked":595,"unmanaged":0}`。
- `node scripts/check-package.mjs`：通过，88 项映射、605 份归档、生成同步。
- 新增回归：`scripts/generation.test.mjs` 的 host-instruction replacement 用例，验证陈旧 `from` 与非白名单源都会被拒绝；对旧生成器运行时失败，对新生成器通过。
- 真实 Pi 宿主（`createAgentSession` + 本地 fixture provider，无模型网络请求）：`/skill:no-prose` 投递的正文为适配后版本，含 `.pi/skills/**`、`~/.pi/agent/skills/**`、`.pi/APPEND_SYSTEM.md`，不含 `.cursor/rules/**`、`.cursor/skills/**`；同一会话里 Pi 从项目 `.pi/skills/project-example` 与用户级 `<agent-dir>/skills/user-example` 两处都加载到技能；`Scope defaults to the repository root…` 原句未改；loader 与 session 错误均为空。
- `check-pi-discovery`：58 个技能全部加载，含 `no-prose`，`diagnostics: []`；`check-pi-commands`：58 个 `skill:` 命令注册，上游归档目录注册 0 个。
- 保真度（`tools/upstream-fidelity.py`）：`skills/no-prose/SKILL.md` 37/37 = 100%；`skills/poteto-help/references/recipes.md` 66/66 = 100%；`skills/poteto-help/SKILL.md` 139/159 = 87.42%，高于单文件 70% 门槛，未新增 allowlist 条目。
