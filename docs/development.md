# 开发、测试与发布

## 宿主基线

Node 门槛为 `>=22.19.0`。开发依赖是 `@earendil-works/pi-ai` 1.10.0、`@earendil-works/pi-coding-agent` 1.10.0、`pi-subagents` 0.90.0（`package.json` 分别声明 `^1.10.0`、`^1.10.0`、`0.90.0`），peer 要求 `pi-subagents >=0.90.0 <0.91.0`。`npm ci` 按当前锁文件实际装出 1.10.0 / 1.10.0 / 0.90.0。验收记录见 [Pi 1.10.0 / pi-subagents 0.90.0 验收](validation-pi-110-pi-subagents-090.md)。

## 本地开发

从源码运行测试或二次开发时，执行 `npm ci --include=dev && npm test`。显式包含开发依赖可以覆盖本机的 `NODE_ENV=production` 或 npm `omit=dev` 设置；改依赖时执行 `npm install --include=dev` 并提交更新后的锁文件。

本机跑全量要放宽单项超时：`generation.test.mjs` 约 226 秒（本轮两轮实测 226.2 / 226.6 秒），超过默认 90 秒。用 `PSTACK_CHECK_TIMEOUT_MS=300000 npm test`，或 `node scripts/run-checks.mjs --plan test --timeout 600000`。

## CI

`.github/workflows/check.yml` 有两个与本包门禁相关的作业：

- `check`（Node 22 / 24 matrix）：`npm ci --include=dev` 后跑 `npm test`、`npm run check:generate`、`npm run check:fidelity -- --record-overall`。
- `pi-smoke`（`pinned` / `latest` 两条腿）：`latest` 额外安装 `@earendil-works/pi-coding-agent@latest`、`@earendil-works/pi-ai@latest`、`pi-subagents@latest`；两条腿都跑 `check-pi-discovery`、`check-pi-commands`、`check-p3-agents`、`check-parallel-roles`，没有 `continue-on-error`。

仓库 main 没有分支保护或 rulesets，因此这些检查只是工作流作业层面的必过条件，不是 GitHub required status check。

`npm run check:fidelity -- --record-overall` 在本机约 120 秒触发包装脚本的 120 秒超时（`spawnSync python3 ETIMEDOUT`），基点上同样失败；同参数直跑 `tools/upstream-fidelity.py` 通过，GitHub CI 的 `check` 作业也通过。这是本机速度问题，原因与现状见 [验收记录](validation-pi-110-pi-subagents-090.md)。

## 质量门禁

本项目采用“固定上游源码（`upstream/`）+ Pi 适配层（`adapters/pi/`）+ 生成分发资源（`skills/`, `agents/`）”的设计：
* `npm run check:generate`：校验固定上游指纹与生成产物，拒绝漂移；当前检查 595 项资源（`--check` 的 `checked` 计数）；
* `npm test`：执行模式持久化、Loop 状态机、生成器、Writer Gate 与保真度门禁行为测试；
* `npm run check:fidelity`：运行指定上游文本对比脚本，默认要求整体至少94%、每个已移植Markdown至少70%；传入 `--record-overall` 时仅卡单文件 70% 阈值、整体值仍打印记录不拦（发版与 CI 使用此模式，原因与现状见 [0.15.51 验收记录](validation-upstream-01551.md)）；
* `npm run check:sim`：真实代码库端到端闭环实测。

## 端到端模拟（`npm run check:sim`）

本项目不仅通过了纯逻辑单测，还在真实的业务代码库（`ledger-app` 金融计算工程）中完成了端到端全链路闭环模拟实测：
1. **真实 Bug 注入**：计算模块存在浮点精度漂移 Bug，单元测试真实失败（exit code 1）；
2. **模式与循环驱动**：激活 `/poteto on`，启动 `/loop run --max-turns 4 --until "node --test test/calculator.test.mjs"`；
3. **真实谓词收敛**：经过 2 轮迭代，模型修复业务精度，测试命令返回 exit code 0，系统自动检测并标记 `completed (predicate-satisfied)` 停止；
4. **机械门禁安全合入**：生成二进制补丁，恢复源工作区，经只读审阅报告校验通过后由 `writer-gate.mjs --apply` 安全合入代码。

## 发布

发布由 tag 驱动：推送 `v*` tag 后，`.github/workflows/publish.yml` 校验 tag 与 `package.json` 版本一致，运行 `npm test`、`npm run check:generate` 和 `npm run check:fidelity -- --record-overall`（仅卡单文件 70% 阈值，整体值仍打印记录，原因与现状见 [0.15.51 验收记录](validation-upstream-01551.md)），再发布 npm。发布使用 npm Trusted Publishing（OIDC），不需要 `NPM_TOKEN`：npmjs.com 上该包的 Trusted Publisher 设为 GitHub Actions、`jiangkoumo/pi-pstack`、`publish.yml`、environment 留空，并允许 `npm publish`；provenance 由 npm 自动生成。

已推送的 tag 若没有发布成功（例如发布工作流后来才改好），用 `workflow_dispatch` 指定该 tag 重发，不移动 tag：

```bash
gh workflow run publish.yml -f tag=v0.4.1
```

0.3.2 的发布目标是由 CI 完成；可信发布者配置与实际结果记录在 [集成验收](validation-032-release.md)。

本地一键发布：

```bash
npm run release -- patch --dry-run   # 跑门禁、显示下一版本，不改文件
npm run release -- patch             # 仅本地 commit + annotated tag
npm run release -- patch --push      # 再 push commit 与 tag
npm run release -- patch --publish   # npm publish 并 push commit 与 tag（需先 npm login）
```

`--publish` 隐含 `--push`；脚本默认只接受 `main` 分支、要求工作区干净，并在任何写入前跑完门禁。支持 `patch` / `minor` / `major`。CI 发布通过 Trusted Publishing（OIDC）完成，不需要在仓库配置 `NPM_TOKEN`；本地 `--publish` 仍需先 `npm login`。预发布版本会自动使用 `next` tag。本地 `--publish` 后 tag 仍会触发 workflow；workflow 会检查该版本是否已存在于 npm，已发布则跳过，避免重复发布。
