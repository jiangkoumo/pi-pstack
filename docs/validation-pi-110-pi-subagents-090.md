# Pi 1.10.0 / pi-subagents 0.90.0 验收记录

## 结论

宿主基线 Pi 1.10.0 / pi-ai 1.10.0 / pi-subagents 0.90.0 成立：三件套按锁文件实际安装，全量检查在 `9dba6c8` 上 44/44 通过，文档已更新到同一基线。验收用例线程在固定头 `d73a518` 上独立重跑全量，44/44、0 失败、0 超时、427.3 秒（`generation.test.mjs` 224.9 秒，`at-r0/head-full.log`）。`9dba6c8..fa9171e` 只改文档（`docs/development.md` 一行耗时、本记录两处数字）：`docs/development.md | 2 +-`、`docs/validation-pi-110-pi-subagents-090.md | 4 ++--`，2 files changed, 3 insertions(+), 3 deletions(-)；代码、测试、生成资源未变。包版本仍是 0.4.1，本次只准备 0.4.2 的变更入口，不 bump 版本、不打 tag、不发布。

## 基线与范围

- P1 最终头：`c383f7cf87fa77b6c7c2ae93ad401dccad308f40`（分支 `wf/p1-pi-110`，基点 `a842f7ae9b491ce4e3a001ccfd2f3dde833f3191`）；P1 报告在 `/data/work/pi-pstack-workflow/cards/P1-pi-110/REPORT-fix-r1.md`，日志在 `/data/work/pi-pstack-workflow/cards/P1-pi-110/logs/`。
- 本卡分支：`wf/p2-docs-042`，从 P1 最终头拉出。提交：`9da68ad` 是八份文档的内容提交；`048f672`、`9dba6c8`、`fa9171e` 是记录修正，只改本记录和 `docs/development.md` 的耗时数字（`9dba6c8..fa9171e` 的 diff 见上节）。本记录自身还有一处修订单独提交，最终头 SHA 见本卡报告。
- 范围：只更新 README、`docs/sources.md`、`docs/port-status.md`、`docs/migration-plan.md`、`docs/integration-decisions.md`、`docs/development.md`、`CHANGELOG.md`，并新增本记录；不改代码、依赖、锁文件与 CI。
- 日期：2026-12-12（UTC）。

## 宿主版本与锁文件

| 项目 | 声明 | 实际安装 |
| --- | --- | --- |
| `@earendil-works/pi-coding-agent` | dev `^1.10.0` | 1.10.0 |
| `@earendil-works/pi-ai` | dev `^1.10.0` | 1.10.0 |
| `pi-subagents` | dev `0.90.0` | 0.90.0 |
| `peerDependencies.pi-subagents` | `>=0.90.0 <0.91.0` | — |
| `engines.node` | `>=22.19.0` | — |

`npm ci --include=dev` 在 worktree 里按锁文件装出上表版本，没有复用其他 checkout 的 `node_modules`。

## 上游

- 源码基线仍是 `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb`（pstack `0.15.51`），pstack 子树 `defc4895e1ba72b7192d051a9560ee9d0c6ad363`。
- `cursor/plugins` main 已到 `c6a1d764ee9eb0308ee099e17c04e566c76128b9`（2026-12-12T01:00:27Z，Merge PR #1512），其 pstack 子树哈希与 `aa9d1dfe` 相同，`aa9d1dfe...c6a1d764` 的 compare 中 pstack 文件数为 0，`pstack/plugin.json` 仍是 `0.15.51`。
- 因此本次不重钉、不改 `upstream/`。

## 检查结果

以下数字来自本卡在 `wf/p2-docs-042` 上的实际运行，日志在 `/data/work/pi-pstack-workflow/cards/P2-docs-042/logs/`。

| 检查 | 结果 |
| --- | --- |
| `node scripts/run-checks.mjs --plan test --timeout 600000` | 44/44 通过，0 失败，0 超时；435.2 秒（`generation.test.mjs` 232.2 秒），运行提交 `9dba6c8`，日志 `logs/final-full.log` |
| `npm run check:generate` | `{"status":"passed","checked":595,"unmanaged":0}` |
| `check-pi-discovery`（`PI_PSTACK_PI_ROOT` 指向安装的 1.10.0） | 58 个 skill commands，0 条 diagnostics |
| `check-pi-commands` | 58 条命令，0 次 model request |
| `check-p3-agents` | `status: passed`，`discoveredCount: 9`（mock） |
| `check-parallel-roles` | `status: passed`，6/6 通过，22 次真实子代理请求；`entryWiring: inline controller factory; production index not wired`，不接生产入口，不证明包清单发现 |
| 全量（验收用例线程，固定头 `d73a518`） | 44/44 通过，0 失败，0 超时；427.3 秒（`generation.test.mjs` 224.9 秒），日志 `at-r0/head-full.log` |
| fidelity 包装脚本 | 约 120 秒后 `spawnSync python3 ETIMEDOUT`，退出码 1；同参数直跑 Python 工具 155.7 秒退出 0，`docs/fidelity.md` 不变 |

`9dba6c8..d73a518` 只改文档，代码、测试、生成资源未变；本次返修之后的提交同样只改文档。

## 运行时注册契约

- pi-subagents 0.90.0 的 `docs/extension-api.md` 仍导出 `pi-subagents:runtime-agent-register:v1`；第 189 行给出事件契约，第 213 行是 `pi.events.emit(...)` 用法，第 220 行给出 `registerAgentViaEvents()`，事件版本为 1。
- `scripts/check-p3-agents.mjs` 用 mock，只证明包存在和事件接线，不证明真实宿主行为。
- 当前生产入口：`package.json` 的 `pi` 只声明 extensions/skills，没有 `subagents.agents`；`extensions/pstack/index.ts` 在 `session_start`/`session_tree` 调用 `refreshRoles`，由 `extensions/pstack/role-agents.mjs` 向 `pi-subagents:runtime-agent-register:v1` 注册角色。包清单发现是 P3 的历史路径。
- `scripts/check-parallel-roles.mjs` 用 inline controller factory（`entryWiring: inline controller factory; production index not wired`），走真实 pi-subagents 公开入口，6/6 通过、22 次真实子代理请求；它验证真实子代理运行与事件契约，不接生产入口，不证明包清单发现。
- P1 已把这两条检查加入 `pi-smoke` 的两条 matrix 腿。

## CI

`.github/workflows/check.yml`：

- `check` 作业（Node 22 / 24）：`npm ci --include=dev` 后跑 `npm test`、`npm run check:generate`、`npm run check:fidelity -- --record-overall`。
- `pi-smoke` 作业（`pinned` / `latest` 两条腿）：`latest` 安装 `@earendil-works/pi-coding-agent@latest`、`@earendil-works/pi-ai@latest`、`pi-subagents@latest`；两条腿都跑 `check-pi-discovery`、`check-pi-commands`、`check-p3-agents`、`check-parallel-roles`，且没有 `continue-on-error`。

仓库 main 没有分支保护或 rulesets（`gh api repos/jiangkoumo/pi-pstack/branches/main/protection` 返回 `Branch not protected`，rulesets 为空），所以「必过」只指工作流作业层面，不是 GitHub required status check。

## 已知本地问题

`scripts/check-upstream-fidelity.mjs:73` 固定 `timeout: 120000`。本机 Python 工具实测 155.7 秒，`npm run check:fidelity -- --record-overall` 在约 120 秒报 `spawnSync python3 ETIMEDOUT`；基点 `a842f7a` 的干净导出同样失败（`cards/P1-pi-110/logs/fidelity-base.log`）。同参数直跑 `tools/upstream-fidelity.py` 退出 0，`docs/fidelity.md` 不变，GitHub CI 的 `check` 作业通过。这是本机速度问题，先于本卡存在，不改超时、不改脚本。

另：本机 `generation.test.mjs` 约 230 秒（本卡三轮 226–232 秒），超过默认 90 秒单项超时，所以全量要用 `PSTACK_CHECK_TIMEOUT_MS=300000 npm test` 或 `node scripts/run-checks.mjs --plan test --timeout 600000`。

## 复验命令

在干净的 worktree（P1 头 `c383f7c` 之上）执行：

```bash
npm ci --include=dev
node -e "for (const k of ['@earendil-works/pi-coding-agent','@earendil-works/pi-ai','pi-subagents']) console.log(k, require('./node_modules/'+k+'/package.json').version)"
node scripts/run-checks.mjs --plan test --timeout 600000
npm run check:generate
PI_PSTACK_PI_ROOT="$PWD/node_modules/@earendil-works/pi-coding-agent" node scripts/check-pi-discovery.mjs
PI_PSTACK_PI_ROOT="$PWD/node_modules/@earendil-works/pi-coding-agent" node scripts/check-pi-commands.mjs
node scripts/check-p3-agents.mjs
node scripts/check-parallel-roles.mjs
node -e "const p=require('./package.json'); console.log(p.devDependencies['@earendil-works/pi-ai'], p.devDependencies['@earendil-works/pi-coding-agent'], p.devDependencies['pi-subagents'], p.peerDependencies['pi-subagents'], p.engines.node, p.version)"
```

fidelity 用同参数直跑工具核对 `docs/fidelity.md` 未变：

```bash
python3 tools/upstream-fidelity.py . --out docs/fidelity.md --json /tmp/pi-p2-fidelity.json --min-overall 0 --flag-kept 0.70 --allow docs/fidelity-allow.txt
git diff --exit-code -- docs/fidelity.md
```

包装命令 `npm run check:fidelity -- --record-overall` 预期约 120 秒报 `spawnSync python3 ETIMEDOUT`、退出码 1。

### 文档交付检查

旧字符串无匹配（退出码 1）：

```bash
rg -n "Pi 1\.4|0\.79\.x|ab87fbc2" README.md docs/sources.md docs/port-status.md docs/migration-plan.md docs/integration-decisions.md docs/development.md
```

`Pi 1.3.0` 只允许出现在 `migration-plan.md` 的 P1 历史行（`首批技能 name 与 frontmatter 已规范，Pi 1.3.0 加载器无诊断`），其余五份文档不应命中；其他历史验收记录（例如 `validation-p3.md`）里的 Pi 1.3.0 是当时实测，保留。

```bash
rg -n "Pi 1\.3\.0" README.md docs/sources.md docs/port-status.md docs/migration-plan.md docs/integration-decisions.md docs/development.md
```

当前基线命中（退出码 0）：

```bash
rg -n "c6a1d764|>=0\.90\.0 <0\.91\.0|Pi 1\.10" README.md docs/sources.md docs/port-status.md docs/migration-plan.md docs/integration-decisions.md docs/development.md
```

新记录被引用（每份至少一条）：

```bash
rg -n "validation-pi-110-pi-subagents-090" README.md CHANGELOG.md docs/*.md
```

相对链接：用验收用例线程的只读脚本（在卡目录，不入仓库），参数是仓库根；基点上退出 1、固定头上退出 0。本次是 108 条链接、0 缺失：

```bash
node /data/work/pi-pstack-workflow/cards/P2-docs-042/at-r0/check-doc-baseline.mjs <repo-root>
```

改动范围与提交：

```bash
git diff --name-only c383f7c..HEAD
git diff --check
git tag --points-at HEAD
git log --format='%an <%ae>%n%B' c383f7c..HEAD
```

第一条应恰为八份文档；`git diff --check` 无输出；tag 为空；作者都是 `jiangkoumo <152110621+jiangkoumo@users.noreply.github.com>`，没有 `Co-authored-by:`。

## 范围外

不改 `package.json` 版本（仍 0.4.1）、`package-lock.json`、`scripts/`、`extensions/`、`skills/`、`agents/`、`adapters/`、`upstream/` 与 `.github/workflows/check.yml`；不打 tag、不 push、不开 PR、不评论、不发布 npm；`/poteto-mode` 兼容别名与 0.5.0 移除计划、上游 pin 0.15.51、88 项支持清单均不动。
