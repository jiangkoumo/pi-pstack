# pstack 0.15.51 同步验收记录

日期：2026-12-06。记录 `pi-pstack` 从上游 `9e278fe4d4ecd8bfe98b1b79bf4be662efb338cc`（pstack `0.15.48`）追平到 `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`（pstack `0.15.51`）时的各卡结论、保真度分析与可复现检查。本文件只记录已实际运行的检查，不改 `package.json` 版本号，也不发布。

上游 main 在 `0.15.51` 之后还有 `ab87fbc2`，其 pstack 子树与 `aa9d1dfe` 完全相同，因此以 `aa9d1dfe` 作为源码基线。

## 1. 各卡集成结论

| 卡 | 范围 | 关键产出与结论 |
| --- | --- | --- |
| T1 重新固定 | 归档、四份清单、`skill-audit` 补行 | `upstream/pstack/**` 605 文件固定到 `aa9d1dfe`；`source-files.json` 605 项；`upstream-inventory.json` 64 技能 / 22 流程 / 2 代理 = 88 项；`port-map.json` 88 条（`ported` 83、`substitute` 5）、`preparedResources` 505；`upstream-manifest.json` 1101 项逐字分发（纯 re-pin 时为 1102，T2 把 launcher 改为 override 后为 1101）。新增 89 文件：22 个 Lean 4 实现、66 个 Lean 测试/语料、`no-prose`。 |
| T2 statechart Lean 4 | Pi 执行边界、launcher override、Lean 门禁 | Lean 4 模式纳入；只接受已安装且版本恰为 `v4.34.1` 的 `lean`/`lake`，绝不自动安装；Node 与 Bun 各自应用同一份 fail-closed 补丁，Deno 拒绝运行；打包 launcher 改为 override 并分发 `entry.mjs`；Lean 套件按上游选择进入常规门禁。详见 [Lean 4 执行边界验收](validation-statechart-lean.md)。 |
| T3 `/no-prose` 与路由 | 新技能、`poteto-help`、recipes | `no-prose` 以 `inherit-body` 生成，仅替换两处 Cursor 目录；`poteto-help` 加 `/no-prose` 行与 `/correct` 对比、更新 `/statechart` 行；`recipes.md` 补 `/reframe` 与 `/no-prose`。 |
| T4 eval 控制项 | `poteto-mode/playbooks/eval.md` | 跟随上游第 1–7 步与回复字段；Pi 不引入 Cursor slug `claude-opus-5-5-medium-fast`，改为角色席位加低 thinking。 |
| T5 文档与记录 | `sources.md`、CHANGELOG、`port-status`、`migration-plan`、README、`skill-audit`、`fidelity.md`、本文件 | 本文件汇总各卡结果；README 计数改为技能 35、上游 88；`fidelity.md` 重跑。 |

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
- 卡 1 的措辞提交先把 `poteto-help` 两行收窄为“归档已更新、已安装索引待 T3 同步”；T3 在其措辞上改成实际已同步的内容（`/no-prose` 行、`/correct` 对比、`/statechart` 行、recipes 的 `/reframe` 与 `/no-prose`），并作为最终措辞保留。`port-map` 只动 `no-prose` 与 `poteto-help` 两个条目，`statechart` 条目由 T2 更新。

## 4. 决策记录

- **Lean 4 模式纳入**：属上游既有能力，按原样跟进，不新增 Pi 宿主依赖。
- **Pi 只接受已安装的 Lean v4.34.1**：`LEAN_SYSROOT` 或 `PATH` 上的 `lean`/`lake`，两者都必须报告正好 `v4.34.1`；缺失或版本不符以退出码 2 停止；绝不运行 `mise`/`elan`/下载器。
- **Lean 测试门禁跟随上游**：注册 `lean-cli`（含 POSIX launcher 用例）、`lean-deps`、`lean-steps`、`lean-view`、`lean-attribute`、`lean-live`、`lean-render`；`fast-check 4.5.3` 固定在根 `devDependencies`。
- **statechart launcher 是 Pi override**：manifest 1101；保留 Node/Bun/Deno 选择，分发 `entry.mjs`；上游原文仍在 `upstream/pstack/**`。
- **不引入 `claude-opus-5-5-medium-fast`**：eval 的派发型代理沿用 `/setup-pstack` 角色席位与低 thinking，不抄 Cursor slug。

详细理由见 [接入决策](integration-decisions.md)。

## 5. 保真度

`npm run check:fidelity` 在组合树上的实际输出：

```text
FAIL overall 93.1% < 94%
{"status":"failed","files":136,"overall":0.9308137762877171,"kept":3054,"upstream":3281,"errors":["Overall fidelity 93.0814% < 94%"]}
```

- 表头：`Files: 136 flagged: 3 overall kept (excluding Cursor substitutions): 3054/3281 = 93%`。
- 整体 **93.0814% < 94%**，与 `0.15.48` 基线 `92.7518%` 同属结构性分母问题，按既有裁决不调整阈值或算法、不改 `docs/fidelity-allow.txt`；CI 与 release 用 `npm run check:fidelity -- --record-overall` 放行整体、只卡单文件 70%。
- 拉低整体的文件：
  - `skills/make-bot-ui/SKILL.md`：MISSING，`kept=0`；净分母 `73 − 2 = 71` 句（`substitute`）。
  - `skills/setup-pstack/SKILL.md`：MISSING，`kept=0`；净分母 `80 − 20 = 60` 句（`substitute`，改为扩展命令）。
  - `skills/poteto-help/SKILL.md`：87.42%，`139/159`（净分母 `173 − 14`），`flagged`（保留 Pi 包机制、`/poteto`、`/setup-pstack` 与 `pstack.json` 说明）。
  - 其余低分文件均在单文件 70% 门槛之上：`worktree-cleanup` 73%、`runtime-forensics` 76%、`how` 77%、`swarm` 84%。
- 两项 MISSING 的净分母合计 `71 + 60 = 131` 句（不是 153；`scripts/check-upstream-fidelity.mjs` 按 `upstream − subst` 计分母）；若不计入，其余文件为 `3054 / (3281 − 131) = 3054 / 3150 = 96.95%`。
- 相对 `0.15.48` 基线的 `kept` 从 2892 升到 3054，净分母从 3118 升到 3281；新增的 Lean 语料与 `no-prose` 逐字正文同时进入两边。`statechart` 重写后为 96%（`134/139`），`eval.md` 为 97.83%（`45/46`，净分母 `48 − 2`），`poteto-help` 为 87.42%（`139/159`）。

## 6. 可复现检查

在仓库根目录执行：

```bash
npm ci
npm test
npm run check:generate
node scripts/check-package.mjs
node scripts/upstream-manifest.mjs --check
npm run check:statechart
npm run check:pi
npm run check:pi:commands
npm run check:fidelity -- --record-overall
```

`check:pi` 与 `check:pi:commands` 需要实际安装的 Pi 包根：

```bash
PI_PSTACK_PI_ROOT=/path/to/node_modules/@earendil-works/pi-coding-agent npm run check:pi
```

实际结果见第 7 节。

## 7. 实测结果

- `npm ci`：干净安装成功（含新增的 `fast-check 4.5.3`）。
- `npm test`：44/44 通过，0 失败，0 超时（`scripts/run-checks.mjs --plan test`）。其中新增 `lean-cli`、`lean-deps`、`lean-steps`、`lean-view`、`lean-attribute`、`lean-render`、`lean-live` 七项。
- `npm run check:generate`：`{"status":"passed","checked":595,"unmanaged":0}`。
- `node scripts/check-package.mjs`：通过，88 项映射、605 份归档、生成同步。
- `node scripts/upstream-manifest.mjs --check`：`{"status":"passed","upstreamSha":"aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb","checked":1101}`。
- `npm run check:statechart`：`statechart-sync` 通过；PNG 用例在未设置 `TLA2TOOLS` 时按设计跳过（`skipped`，原因写明缺少 TLC），不冒充 SVG 验证。
- `npm run check:pi`：58 个技能全部加载，含 `no-prose` 与 `statechart`，`diagnostics: []`。
- `npm run check:pi:commands`：58 个 `skill:` 命令注册，上游归档目录注册 0 个。
- `npm run check:fidelity -- --record-overall`：通过（整体值记录为 93.0814%，无单文件错误）；默认模式仍为 `FAIL overall 93.1% < 94%`，见第 5 节。
- `scripts/statechart-adapter.test.mjs`：19 pass、0 fail、2 skip（真实 TLC 与 Pele 缓存两项按环境跳过）；新增 elan 代理零调用（含 `LEAN_SYSROOT=$HOME/.elan`）、elan 已安装 toolchain 直用两项。
- 新增回归：`scripts/generation.test.mjs` 的 host-instruction replacement 用例，验证陈旧 `from` 与非白名单源都会被拒绝；对旧生成器运行时失败，对新生成器通过。
- 真实 Pi 宿主（`createAgentSession` + 本地 fixture provider，无模型网络请求）：`/skill:no-prose` 投递的正文为适配后版本，含 `.pi/skills/**`、`~/.pi/agent/skills/**`、`.pi/APPEND_SYSTEM.md`，不含 `.cursor/rules/**`、`.cursor/skills/**`；同一会话里 Pi 从项目 `.pi/skills/project-example` 与用户级 `<agent-dir>/skills/user-example` 两处都加载到技能；`Scope defaults to the repository root…` 原句未改；loader 与 session 错误均为空。
- 保真度单文件（净分母 `upstream − subst`）：`skills/no-prose/SKILL.md` `36/36` = 100%；`skills/poteto-help/references/recipes.md` `66/66` = 100%；`skills/poteto-help/SKILL.md` `139/159` = 87.42%，高于单文件 70% 门槛，未新增 allowlist 条目。

## 8. 已知限制

- **整体保真度低于 94%**：`93.0814% < 94%`，原因与 `0.15.48` 相同，是两个 `substitute` 条目进入分母；按既有裁决接受，不改阈值、算法或 allowlist。
- **真实 Lean 展开**：`lean-live.test.ts` 在无 `LEAN_SYSROOT` 时按上游跳过（本组合树的常规运行即此路径）；card 2 已在真实 Lean 4.34.1 上跑过 18/18，见 [Lean 4 执行边界验收](validation-statechart-lean.md)。本组合树未重跑真实工具链，操作者源码的展开仍需自行安装 Lean v4.34.1。
- **`lean-render.test.ts`**：首次运行会向用户缓存安装 Pele 与 mermaid，需要网络；CI 缓存未命中时耗时更长。
- **原生 Windows**：Lean 解析、信号清理与 launcher 可执行位未在原生 Windows 实机验证。
- **Deno**：Deno 2.x 无法承载加载期补丁。入口在检查 replay 之前就拒绝 Deno，因此任何 Deno 运行（包括设置 `STATECHART_LEAN_REPLAY`）都以退出码 2 结束，回放模式在 Deno 上也不可用；需要回放时用 Node 或 Bun。
