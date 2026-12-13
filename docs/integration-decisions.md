# 接入决策与阻碍处理

核对日期：2026-10-16。结论适用于上游 pstack 0.15.25 固定提交，以及本机 pi-subagents 0.78.0。两项前置阻碍已经转化为有证据的实现路线；实际技能行为和真实子代理运行仍须按移植计划验收。

当前基线（2026-12-12）：Pi 1.10.0 / pi-subagents 0.90.0（peer `>=0.90.0 <0.91.0`）。本文件早期段落保留当时的核对版本；当前结论以 [Pi 1.10.0 / pi-subagents 0.90.0 验收](validation-pi-110-pi-subagents-090.md) 为准。

## 后续架构决定：固定源码与 Pi 适配层

用户在核对官方 Claude Code 接入后，已同意后续采用“固定上游源码＋Pi 适配层＋生成分发资源”。参考实现与证据边界见 [来源与证据](sources.md#官方跨宿主接入的参考证据)，实施顺序见 [P2.5](migration-plan.md#p25生成式适配迁移)。本节是后续决定；下文隔离检查记录仍保留原核对范围。

| 层次 | 后续职责 | 当前状态 |
| --- | --- | --- |
| 固定上游原文 | 从固定 SHA 归档原始技能、流程与代理，保留指纹和 MIT 作者声明 | 已有 P1 所需原文；基线保持不变 |
| Pi 适配层 | 集中工具、路径、技能调用、模型和授权映射；显式保存 P1 必要语义覆盖及外部依赖替代路线 | adapters/pi/ 已建立（harness.md + overrides/） |
| 生成资源 | 依据显式清单输出 skills/，P3 再输出 agents/；检查确定性、来源、链接及漂移 | 生成器已实现，skills/ 已由生成器维护并通过漂移检查 |
| Pi 运行时 | 保留模式开关、活动分支状态、项目 trust 和角色配置；P3 再接实际委派 | P2 已实现并验证，见 [契约](validation-p2.md) |

官方 Claude Code 方案中的非 Claude 模型回退、跳过 setup-pstack、将云环境映射为本地 worktree 和仅以提示约束只读，均不作为 Pi 的默认契约。Pi 继续保留精确模型校验、角色配置、明确的能力缺失处理和实际工具权限限制；本地 worktree 不能表示已经具备 Cursor 云代理能力。

优先复用通用正文，保留 P1 对 correct、三流程及原则的已验证修改，迁为显式规则、模板或覆盖。涉及能力缺失、授权和行为差异时逐项判断，不做全局字符串替换。未映射字段或依赖由生成检查拒绝，先修适配再生成。资源通过生成检查只代表结构正确，只有真实验收通过才能在 port-map.json 中声明支持。

## 结果

| 原阻碍 | 结论 | 采用方案 |
| --- | --- | --- |
| pi-subagents 代理发现与注册机制不明 | 已核实，并通过隔离模块检查 | P3 用 package.json 的 pi.subagents.agents；当前生产入口为运行时事件注册；代理用 pstack 命名空间 |
| Cursor 专属技能无已知替代方案 | 已核实公开内容、许可证及需要重写的边界 | 适配 deslop/control-cli/control-ui；独立编写 Pi 的 create-skill 流程 |

本次未安装 pi-pstack、未改用户全局配置、未发起子代理或模型请求。模块检查不能证明完整 Pi 会话中的子代理启动、取消、权限和技能遵循已经通过。

## 代理发现：P3 的包清单路径与当前运行时注册

pi-subagents 0.78.0 的 docs/agents.md 及 src/agents/agents.js 明确支持两种等价声明：顶层 pi-subagents.agents 或 pi.subagents.agents。0.90.0 的 `docs/agents.md` 仍支持同样两种声明，当前 peer 范围为 `>=0.90.0 <0.91.0`；下面的记录保留 0.78.0 的核对原文。P3 采用后者；当前生产入口改用运行时事件注册（见下节）。下面是 P3 时的目标配置：

```json
{
  "pi": {
    "extensions": ["./extensions/pstack/index.ts"],
    "skills": ["./skills"],
    "subagents": {
      "agents": ["./agents"]
    }
  }
}
```

P3 实施时 package.json 曾完整声明 skills、extensions 与 subagents.agents，并通过生成器导出 agents/，完成了当时的真实子代理接入验收。当前 package.json 的 `pi` 只有 extensions 与 skills，没有 `subagents.agents`。Pi 核心读取 extensions/skills；pi-subagents 读取 subagents.agents 或运行时注册。仅把 pi-subagents 写成 npm dependency 不等于它的 Pi 扩展已加载，本项目不靠依赖目录中的另一份扩展实例隐式启动它。

初版把多代理定义为可选集成：已加载 pi-subagents 时启用；缺失时单代理技能仍可用，多模型步骤明确不可用。当前操作者已有该扩展。对其他用户提供依赖检测与配置说明；若未来追求新环境中的单命令全功能安装，需要在 P4 单独验证依赖资源打包/加载方案。

文件内使用 name: poteto-agent、package: pstack，得到 pstack.poteto-agent；另一代理为 pstack.comment-sicko。原始文件名不决定命名空间。优先级是 builtin < package < user < project，操作者可以用设置覆盖包内定义。

项目包受到项目 trust 过滤。用户通过 pi install 注册的本地路径、npm/Git 包可以被发现；一次性的 pi -e 路径是否进入 pi-subagents 的扫描范围未在本次验证，不能作为默认安装路线。

## 运行时注册：当前生产入口

公开导出 pi-subagents/agents 提供 registerAgent 与 registerAgentViaEvents；事件名为 pi-subagents:runtime-agent-register:v1，版本为 1。跨扩展应优先通过事件向已加载的 pi-subagents owner 注册，以免把代理登记到错误的 ExtensionAPI 实例。

事件调用同步返回可 dispose 的 registration；没有 owner 时抛出明确错误。初始化后要避免重复注册，退出/reload 时释放。不要同时用文件发现和运行时注册定义同一代理；运行时合并会拒绝配置代理/别名冲突。

本次检查覆盖缺少 owner 的错误、注册、重复名称拒绝和 dispose 幂等性。未在真实 Pi 扩展宿主中检查事件时序、reload、shutdown 或后台子进程传播。P3 首版采用文件发现；当前生产入口使用运行时事件注册。

0.90.0 复核（2026-12-12）：事件名仍是 `pi-subagents:runtime-agent-register:v1`，版本为 1；安装包 `node_modules/pi-subagents/docs/extension-api.md` 第 189、213、220 行仍给出事件契约、`pi.events.emit(...)` 用法与 `registerAgentViaEvents()`。`scripts/check-p3-agents.mjs` 用 mock，只证明包存在和事件接线；`scripts/check-parallel-roles.mjs` 走真实 pi-subagents 公开入口，结果为 6/6 通过、22 次真实子代理请求。P1 已把这两条检查加入 `pi-smoke` 的两条 matrix 腿。当前生产入口就是运行时事件注册：`extensions/pstack/index.ts` 在 `session_start`/`session_tree` 调用 `refreshRoles`，由 `extensions/pstack/role-agents.mjs` 向该事件注册角色，`package.json` 未声明 `subagents.agents`。`check-parallel-roles` 用 inline controller factory，输出 `entryWiring: inline controller factory; production index not wired`，验证真实子代理运行与事件契约，不验证生产入口接线或包清单发现。逐项结果见 [Pi 1.10.0 / pi-subagents 0.90.0 验收](validation-pi-110-pi-subagents-090.md)。

运行时定义与文件 frontmatter 字段并非完全同名，例如 defaultAsync 对应文件 async；advertise 不支持运行时注册。不要把 Markdown frontmatter 原样当注册对象传入。

## 代理上下文、工具与模型

| 项目 | 决策 |
| --- | --- |
| 基础提示 | systemPromptMode: append，保留 Pi 基础工具契约 |
| 项目规则 | inheritProjectContext: true；交接仍需显式写入关键硬规则 |
| 全局规则 | inheritGlobalContext 默认 false；本机全局文件硬门禁必须进入交接，不假设自动继承 |
| 技能 | inheritSkills: false；显式提供主技能绝对路径，并按实际选取 skills/skillPath |
| 后台 | async: true；等待使用原生完成通知，避免轮询等待 |
| 角色 | writer 与 read-only 明确分开；acceptanceRole 仅用于验收推断，不是工具权限 |
| 只读工具 | 使用实际只读 allowlist；不授予 edit/write/bash 来假装只读；codemode 和 MCP 的间接能力也需核实 |
| 扩展工具 | allowlist 不负责加载 provider；需要扩展工具时显式核实 provider 与子会话加载方式 |
| 模型 | 不保留 Cursor 固定 slug。P3 直接调用：角色未配置时不传 model，保留 pi-subagents 用户默认；显式 inherit 解析为父模型精确 ID；thinking 校验后编码为 provider/id:thinking；显式单次 model 优先且精确校验。脚本工作流、slash 与 delegation 事件尚未接入 |
| 并发写入 | 一个 cwd/worktree 只允许一个 writer；managed worktree 要求源仓库干净且有可用基线 |

Pi-subagents 的 thinking 支持 off/minimal/low/medium/high/xhigh/max，模型实际支持的级别还需检测。不得通过替换 Cursor slug 中的字符串来生成 Pi 模型名，不得在模型出错后静默切换供应商。

技能中要求自动 fan-out 的步骤需要适配当前操作者的委派授权规则。进入模式不意味着获得所有代理、推送或合并权限。缺少多模型依赖时，不将一次单模型检查报告成多模型独立审阅。

## Cursor 外部技能的具体替代

| 上游依赖 | 核实结果 | Pi 实现路线 | 验收 |
| --- | --- | --- | --- |
| deslop | cursor-team-kit 的公开 SKILL.md；不含私有 API | 适配成 pstack-deslop，比较当前任务基线与 diff，保留局部风格、行为和最小改动约束；不硬编码 main | 清理任务引入的问题，相关行为检查通过，不改用户既有改动 |
| control-cli | 公开的本地 harness 方法，使用仓库脚本、tmux 或 PTY | 适配 pstack-control-cli；优先已有测试驱动，临时进程有超时、输出上限和按 PID 清理 | 在可控 CLI 中驱动输入、观察输出、退出并确认进程结束 |
| control-ui | 公开的 browser/CDP 方法；包含 Playwright 示例 | 适配 pstack-control-ui 的能力路由；本机浏览器走 ego-browser，多步线性任务按 ego-decision-layer 规则；不复制启动另一浏览器的示例 | 通过真实页面状态验证，保存必要证据，并按技能关闭 TaskSpace |
| create-skill | Cursor 内置，pstack 与 kit 均无可导入的实现文件 | 自编 pstack-create-skill；依照 Pi docs/skills.md 和 Agent Skills 规范，写 name/description、相对引用、发现及 /reload 检查；已有技能优先直接编辑实体 | 生成技能可以发现与显式调用；触发性变更才进行合适的任务评估 |

以上是已核实的替代路线，目标技能尚未实现。ego-browser 是本机浏览器路由的可用条件，不是所有分发环境的强制依赖；其他环境若没有符合操作者规则的驱动，必须报告缺少能力。Electron/原生应用不自动等价于普通网页，不能宣称已由 ego-browser 全部覆盖。

cursor-team-kit 的这三份技能采用 MIT，Copyright (c) 2026 Cursor。许可已归档至 [LICENSES/cursor-team-kit.txt](../LICENSES/cursor-team-kit.txt)。独立编写 create-skill 不宣称复制或还原 Cursor 私有内置实现。

来源：[deslop](https://github.com/cursor/plugins/blob/f713f14203cd6420cec13cd7c55c32d598dbab68/cursor-team-kit/skills/deslop/SKILL.md)、[control-cli](https://github.com/cursor/plugins/blob/f713f14203cd6420cec13cd7c55c32d598dbab68/cursor-team-kit/skills/control-cli/SKILL.md)、[control-ui](https://github.com/cursor/plugins/blob/f713f14203cd6420cec13cd7c55c32d598dbab68/cursor-team-kit/skills/control-ui/SKILL.md)、[kit LICENSE](https://github.com/cursor/plugins/blob/f713f14203cd6420cec13cd7c55c32d598dbab68/cursor-team-kit/LICENSE)。

## 扫描中发现的额外范围

[依赖扫描记录](dependency-audit.json) 覆盖固定提交下的 158 份文本源码，包括 57 个技能、23 份 playbook、2 个代理和其余 76 份说明/脚本等文件。它记录关键词命中及上游行号；这些是依赖线索，不是逐文件语义兼容认证。关键技能、代理、工具脚本和外部技能另外人工核对。

| 发现 | 范围与处理 |
| --- | --- |
| 57 个技能中 54 个在 skills/，3 个在 automations/benny/ | 不把 Benny 当作普通技能包原样装入初版；两套 Cursor automations、Slack 和 Linear 等集成留在后期显式适配 |
| 两份插件清单共存 | 固定提交同时包含 pstack/plugin.json 与 pstack/.cursor-plugin/plugin.json；以 Git tree 和原始文件为准 |
| Bun 脚本 | bootstrap.ts 使用 Bun.spawnSync、import.meta.dir 和 frozen lock 安装；P1 不执行上游 bootstrap，首期走 Pi/项目已有验证程序，后期决定移植到 Node 或声明 Bun 依赖 |
| worktree-audit.sh | 硬编码 ~/.cursor/projects/.../agent-transcripts；须移除 Cursor 扫描逻辑或改用范围明确的 Pi 会话证据；清理流程留待后期 |
| recall/reflect/eval 等会话路径 | 需要按 Pi 当前会话/活动分支解析，不遍历无关工作区；尚无完整会话适配实现 |
| 云环境与 webhook | environment: cloud、Cursor cloud agent URL 和 api2.cursor.sh/automations 不映射为本地隔离的同义词；Benny、make-bot-ui 和云端流程明确延后 |
| /loop | 不能只替换成无限 continue；保留 P5 的停止谓词、预算、取消与恢复验收 |

这些后期适配点不阻碍 P1 的核心技能开始实现，但会阻止项目宣称全功能兼容。

## 本次可复现检查

检查脚本：[scripts/check-subagent-integration.mjs](../scripts/check-subagent-integration.mjs)。隔离 fixture 在 scripts/fixtures/subagents/，只包含虚构代理和无凭证设置。

在项目根执行（替换实际 pi-subagents 安装路径）：

```bash
PI_CODING_AGENT_DIR="$PWD/scripts/fixtures/subagents/user" node scripts/check-subagent-integration.mjs /Users/jiangkoumo/.pi/agent/npm/node_modules/pi-subagents "$PWD/scripts/fixtures/subagents"
```

本次结果：退出码 0，status 为 passed，以下 8 项检查通过：包清单发现、frontmatter 解析、项目覆盖、项目 trust、事件注册、重名拒绝、幂等 dispose、缺少 owner 报错。没有模型调用、没有子代理启动、没有真实扩展宿主启动。

脚本为了核实当前安装模块的真实行为，使用了 pi-subagents 内部 discovery/listener 导入；这些路径是诊断探针，不是未来发布扩展应依赖的稳定公共 API。正式集成采用包清单或公开事件契约。

## 已解除与仍待验收

已解除：代理如何随包分发、代理名称/上下文/工具的字段契约、三项公开技能的替代来源与许可、create-skill 的独立实现方向。

后续状态：P1 单代理子集、P2 模式与角色配置，以及 P2.5 生成式适配迁移与真实场景验收均已完成，分别见 [P1 验收](validation-p1.md)、[P2 验收](validation-p2.md)、[P2.5 验收](validation-p2-5.md) 与 [真实场景检查](validation-p2-5-live.md)。本文件早期核对记录中的“尚未实现”描述的是当时建档时的检查边界，不替代当前验收记录。

更新记录（2026-10-19）：P3 多代理角色接线、物理只读隔离、双模型审阅、Writer Gate 与 P4 本地打包/隔离安装/升级/卸载主路径均已通过实证验收，见对应验收记录。当前仍待推进项为 P5 规划范围及未授权的 npm 发布。

更新记录（2026-12-12）：宿主升到 Pi 1.10.0 / pi-ai 1.10.0 / pi-subagents 0.90.0（peer `>=0.90.0 <0.91.0`），全量检查 44/44 通过；修复 `p2-runtime` sidecar 夹具的父目录创建（Pi 1.8+ 会话目录延迟创建，产品代码不变）；`pi-smoke` 的 latest 腿改为硬失败并让两条腿都跑 `check-p3-agents` 与 `check-parallel-roles`。上游 pstack 基线不变。见 [Pi 1.10.0 / pi-subagents 0.90.0 验收](validation-pi-110-pi-subagents-090.md)。

## 0.15.42–0.15.48 上游变更的 Pi 处置记录

上游 `0.15.36 → 0.15.48`（`c742dd61..9e278fe4`）期间的模型路由与新增技能处置如下：

1. **`setup-pstack`（0.15.42–0.15.48，含 `bf0c7cd`、`2f87c85`、`e58dd04`、`dd24b670`）**：
   - 上游连续调整了 `pstack/skills/setup-pstack/SKILL.md` 的 Cursor `.mdc` 规则逻辑：删去已退役的 Cursor 角色行（`hardest tasks`、`architect runners`、`reflect tooling`、`why investigators`、`how explorer`、`how explainer`、`why synthesizer`、`reflect judgment, divergent, synthesizer`）；引入 `# defaults: 2` / `# defaults: 3` 迁移规则与将旧 Cursor 模型 slug 及非目标面板档位替换为 Cursor 默认模型 slug（`0.15.45` `dd24b670` 将面板 Gemini 席位迁至 `xhigh`）的逻辑；将预算选项由 4 档缩减为 3 档（取消 `unlimited — max reasoning`，将旧 `# budget: unlimited` 迁移为 `large`），并标注跨模型家族同供应商判别规则（`arena cross-judge pool`）。
   - **Pi 处置（维持 `substitute` / `extension-command`，不改扩展）**：Pi 侧通过 `extensions/pstack/index.ts` 的 `/setup-pstack` 命令与 `extensions/pstack/runtime.mjs` 读写 `~/.pi/agent/pstack.json` 与 `.pi/pstack.json`。Pi 原生 `ROLES`（`code`、`bug-fix`、`perf`、`hillclimb`、`judgment`、`strongest`、`review`、`prose`、`verification`）从一开始就不包含上述已退役 Cursor 角色，也不存在 `.mdc` 文件、`# defaults: 3` 迁移规则、`unlimited/large/medium/small` 预算档或硬编码 Cursor 模型 slug；`/setup-pstack` 直接基于 `ctx.modelRegistry.getAvailable()` 与 `getSupportedThinkingLevels(model)` 校验精确 `provider/id` 与 thinking 级别；未配置角色不设 `model`（沿用 `pi-subagents` 默认值），仅当显式将 `model` 设为 `inherit` 时才选取当前会话的 `provider/id`。经逐提交核对，未发现适用于 Pi 扩展的新增行为变动，因此不修改 `extensions/**`、不引入 Cursor 模型名或预算迁移逻辑。
2. **`poteto-mode` 与 `arena`（`dd24b670`，0.15.45）**：
   - 上游仅将 Cursor 面板席位默认模型档位调整至 `xhigh` 并更新相关档位措辞。
   - **Pi 处置（不抄入 Cursor slug）**：Pi 的 `poteto-mode` 与 `arena` 模板通过 `/setup-pstack` 角色配置和用户 `agentOverrides` 解析可用模型，遵循「模型必须来自实际可用列表、不硬编码 Cursor 模型」原则，模板无需引入该上游模型名。
3. **`reframe`（`2dd5c0cc`、`9e278fe4`，0.15.47–0.15.48）**：
   - 上游新增纯 prompt 技能 `pstack/skills/reframe/SKILL.md`（自带 `disable-model-invocation: true`，无 Cursor 专有工具/路径/模型引用）并在 `poteto-help` 的技能选择表加入 `/reframe`。
   - **Pi 处置（`inherit-body` + 路由表联动）**：在 `docs/port-map.json` 以 `disposition: "ported"`、`strategy: "inherit-body"` 生成 `skills/reframe/SKILL.md`（不新建冗余 override 模板，也不新增扩展命令，通过 `/skill:reframe` 显式调用），并在 `adapters/pi/overrides/skills/poteto-help/SKILL.md.template` 技能选择表加入 `/reframe` 链接；相关记录见 [0.15.48 验收记录](validation-upstream-01548.md)。

## 0.15.49 statechart Lean 4 的 Pi 执行边界

上游 `4d5593ed`（0.15.49）为 `/statechart` 加入 Lean 4 证明编译，`eb55343a`（0.15.50）重写 `statechart` 正文，`aa9d1dfe`（0.15.51）是当前固定点。上游 Lean 算法、`scripts/lean/**`、测试与 `lean-corpus/**` 按原样归档并逐字分发；Pi 只新增执行边界，不改变证明分析、退出码或图表语义。

### 决定：Lean 4 模式纳入

Lean 4 模式进入本包。理由：它属于上游 `/statechart` 的既有能力，用户已要求按上游原样跟进，且不需要 Pi 增加新的宿主依赖；工具链缺失时命令会明确失败，不影响 TLA+ 模式或其余技能。

### 决定：Pi 只使用已安装的 Lean v4.34.1，绝不触发安装

上游 `scripts/lean/run.ts` 的解析顺序是 `LEAN_SYSROOT` → `PATH` 上的 `lean`/`lake` → `mise` 的 `http:lean[...]@4.34.1`（必要时 `mise install` 下载）。后两条都可能触发安装：`mise` 是显式下载，`PATH` 上的裸名字在 elan 下是代理，会按 `lean-toolchain` 选择并下载缺失的工具链。因此 Pi 替换整个 `resolveToolchain`，不执行上游这套解析：

- 解析顺序：`LEAN_SYSROOT` → `PATH` 上真实存在的 `lean`/`lake` 文件 → elan 已安装的 `$ELAN_HOME/toolchains/leanprover--lean4---v4.34.1/bin`。三条路径都执行绝对路径，`lean --version` 与 `lake --version` 都必须报告 `v4.34.1`；只有 lean 匹配而 lake 不匹配也以退出码 2 停止，不进入提取。
- 绝不按裸名字运行 `lean` 或 `lake`。elan 代理按真实路径位于 elan bin 目录、同目录存在 `elan` 可执行文件或符号链接指向 elan 来识别，识别到就跳过；只读取 elan 的 `toolchains/` 目录找已安装工具链，不运行 `elan`、`lean` 或 `lake` 去探测。`LEAN_SYSROOT` 也先做同一代理检查：`LEAN_SYSROOT=$HOME/.elan` 这种自然写法指向的仍是代理，直接以退出码 2 拒绝，不会探测。
- 缺失、版本不符、`LEAN_SYSROOT` 缺 `bin/lean` 或 `bin/lake`、或只找到 elan 代理时，命令以退出码 2 停止，不写输出目录，也不调用任何可能下载的二进制。
- 绝不运行 `mise`、`elan`、裸 `lean`/`lake` 或任何下载器；提示只说明由操作者自行安装，并给出 `LEAN_SYSROOT` 或真实 bin 目录两条安全路径。
- `lean-toolchain` 仍按上游规则只接受 `v4.34.1`；没有 `lean-toolchain` 的独立 `.lean` 文件同样要求已安装的 v4.34.1 工具链。

实现方式与 TLC 边界一致：`adapters/pi/statechart/patch.mjs` 定义唯一的补丁文本，在加载 `lean/run.ts` 时用 `lake-tools.mjs` 的 `findLean()` 替换整个 `resolveToolchain`。替换后断言源码不含 `file: "mise"`、`file: "lean"`、`file: "lake"`，且仍调用 `findLean`；锚点不匹配即抛错拒绝执行（fail-closed）。Node 由 `hook.mjs` 的 `module.registerHooks` 应用补丁，Bun 1.4 没有 `registerHooks`，由 `bun-plugin.mjs` 的 `Bun.plugin` 应用同一份补丁；入口按运行时选择注册方式，并把 `--import`/`--preload` 带进 detached worker。Deno 的 `registerHooks` 会接受 hook 但不改写加载的源码，因此 Deno 上的任何运行（包括设置 `STATECHART_LEAN_REPLAY`）都以退出码 2 拒绝，而不是退回上游 mise。launcher 的 Deno 分支不再传 `--import`：该参数在 Deno 2.4 前不存在，2.8.0–2.8.2 从 `--import` 注册 hook 会死锁；入口不静态导入 hook，所以每个 Deno 2.x 都能到达拒绝。

### 决定：打包 launcher 是 Pi override（manifest 1101）

上游 `skills/statechart/scripts/statechart` 启动器直接执行 `statechart.ts`，会绕过加载钩子，因此它不能逐字分发。Pi 把它改为显式 override：源文件是 `adapters/pi/overrides/skills/statechart/scripts/statechart.template`，保留上游的 Node/Bun/Deno 版本选择与参数传递，只把最终执行的脚本换成 `adapters/pi/statechart/entry.mjs`；Deno 分支不传 `--import`，每次运行都由入口以退出码 2 拒绝，回放也不例外。上游原文仍逐字保存在 `upstream/pstack/**`。这一条使 `upstream-manifest.json` 的逐字分发项从纯 re-pin 的 1102 降为 1101（605 份归档 + 496 份逐字 `skills/` 文件），不是漏项。

### 决定：Lean 测试门禁跟随上游

上游 `.github/workflows/validate-plugins.yml` 以 `test/*.test.ts` 选择 Lean 套件。Pi 的 `scripts/run-checks.mjs` 跟随同一选择：

| 套件 | 依赖 | 处理 |
| --- | --- | --- |
| `lean-cli.test.ts` | `STATECHART_LEAN_REPLAY` 语料 | 注册全部用例，含上游 POSIX launcher 用例（打包 launcher 改为分发 `entry.mjs`，用例按 Pi 入口断言） |
| `lean-deps`、`lean-steps`、`lean-view`、`lean-attribute` | 纯 TS | 注册 |
| `lean-live.test.ts` | 真实 Lean（`LEAN_SYSROOT`） | 注册；无 `LEAN_SYSROOT` 时按上游行为跳过 |
| `lean-render.test.ts` | 向用户缓存安装 Pele 1.9.0、mermaid 11.16.0 与 jsdom | 注册，按上游行为运行；首次运行需要网络 |

`fast-check` 是上游 `skills/statechart/scripts/package.json` 已声明的测试依赖（`4.5.3`），`lean-attribute` 与 `lean-render` 直接导入。Pi 在根 `devDependencies` 固定同一版本，保证干净 clone 的 `npm ci` 能跑注册套件；不改变上游包清单。

`STATECHART_LEAN_REPLAY` 只证明编译器对固定 facts 的输出，不证明操作者的 Lean 源码；需要真实证明时必须以 Lean v4.34.1 实际展开源码。相关验收记录见 [Lean 4 执行边界验收](validation-statechart-lean.md) 与 [0.15.51 验收记录](validation-upstream-01551.md)。

### 决定：不引入 `claude-opus-5-5-medium-fast`

上游 eval 流程为只做派发/轮询/打包的代理指定 Cursor 模型 slug `claude-opus-5-5-medium-fast`。Pi 不抄 Cursor slug，沿用角色席位：该代理使用 `/setup-pstack` 配置的席位，并以低 thinking 级别运行；模板明确禁止为派发型代理硬编码 Cursor slug。这与既有「模型必须来自实际可用列表、不硬编码上游 Cursor 模型」的规则一致。
