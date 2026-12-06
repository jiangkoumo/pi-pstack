# statechart Lean 4 执行边界验收

上游 `4d5593ed`（pstack 0.15.49）为 `/statechart` 增加 Lean 4 证明编译；Pi 适配固定在 `aa9d1dfe`（0.15.51，Lean 内容与 `4d5593ed` 相同）。本记录覆盖 Pi 执行边界、各运行时的补丁方式与门禁；真实 Lean v4.34.1 的展开结果另见「真实工具链」一节。

## 改动

| 文件 | 改动 |
| --- | --- |
| `adapters/pi/statechart/entry.mjs` | 用法串补 Lean 4 形式（`FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]`）、`--tactics` 说明与 Lean 解析策略；旧参数迁移提示补 Lean 对应项。argv 仍整体转交 `statechart.ts`，因此 `--tactics` 原样透传。入口本身不再静态导入 Node 专用 hook，因此 Bun 与 Deno 都能加载；Bun 走插件补丁，Deno 在入口处以退出码 2 拒绝（无法改写加载的源码）。 |
| `adapters/pi/statechart/paths.mjs` | 只解析 `scriptsRoot`，不含 `node:module`，供入口与补丁共用。 |
| `adapters/pi/statechart/patch.mjs` | 唯一的补丁定义：TLC 的 `findTlc`，以及用 `lake-tools.mjs` 的 `findLean()` 替换整个 Lean `resolveToolchain`；纯字符串处理，Node 与 Bun 共用。替换后断言不含 `file: "mise"`、`file: "lean"`、`file: "lake"` 且仍调用 `findLean`。锚点不匹配即抛错拒绝执行。 |
| `adapters/pi/statechart/hook.mjs` | Node 的注册层：`module.registerHooks` 调用 `patchSource()`；`--import` 让 detached worker 也注册。 |
| `adapters/pi/statechart/bun-plugin.mjs` | Bun 的注册层：Bun 1.4 没有 `module.registerHooks`，改用 `Bun.plugin` 的 `onLoad` 应用同一个 `patchSource()`；launcher 与入口用 `--preload` 加载，`process.execArgv` 会把它带进 worker。 |
| `adapters/pi/statechart/lake-tools.mjs` | Pi 的完整 Lean 解析器，替换上游 `resolveToolchain`：`LEAN_SYSROOT`、真实 `PATH` 文件、或 elan 已安装的 toolchain 目录；从不按裸名字执行 `lean`/`lake`（elan 代理会下载），只读取 elan 的 `toolchains/` 目录；`lean --version` 与 `lake --version` 都必须报告 `v4.34.1`。 |
| `adapters/pi/overrides/skills/statechart/scripts/statechart.template` | 打包后的 launcher 由逐字分发改为显式 override：保留上游的 Node/Bun/Deno 版本选择与参数传递，但分发到 `adapters/pi/statechart/entry.mjs`。Node 走 `--import hook.mjs`，Bun 走 `--preload bun-plugin.mjs`，Deno 直接拒绝运行。 |
| `adapters/pi/statechart/skill-replacements.json` | Lean 4 命令示例改走 Pi 入口；删除「`mise http:lean` 自动安装」的解析描述，改为 Pi 只查 `LEAN_SYSROOT`、真实 `PATH` 文件或 elan 已安装的 toolchain，从不安装。 |
| `adapters/pi/statechart/skill-tail.md` | 固定提交更新为 `aa9d1dfe`；补 Lean 4 入口、`LEAN_SYSROOT`/真实 `PATH`/elan 已安装 toolchain 与 `v4.34.1` 规则、Lean 图表读取顺序、退出码 1 的审计含义，并明确 `STATECHART_LEAN_REPLAY` 不等于真实证明。不再声称 Pi help 含上游的自动安装说明。 |
| `scripts/run-checks.mjs` | 按上游 `validate-plugins.yml` 的选择方式注册 `lean-cli`（含 POSIX launcher 用例）、`lean-deps`、`lean-steps`、`lean-view`、`lean-attribute`、`lean-render`、`lean-live`。 |
| `package.json` / `package-lock.json` | 根 `devDependencies` 固定 `fast-check 4.5.3`（与上游 `skills/statechart/package.json` 一致）。 |
| `scripts/statechart-adapter.test.mjs` | 更新用法/迁移断言；新增 `lean/run.ts` fail-closed、两个入口都不调用 mise、elan 代理零调用、elan 已安装工具链直用、Lean/Lake 版本组合、Bun 边界、Deno 拒绝、`--tactics` 透传等用例；launcher 禁令覆盖整份生成正文。 |
| `docs/integration-decisions.md` | 记录 Lean 工具链策略、各运行时补丁方式与门禁选择。 |

上游 `scripts/lean/**`、`scripts/test/lean-*` 与 `lean-corpus/**` 逐字保留，未修改算法、退出码或图表语义。

## 策略

- 解析顺序：`LEAN_SYSROOT` → `PATH` 上真实存在的 `lean`/`lake` 文件 → elan 已安装的 `$ELAN_HOME/toolchains/leanprover--lean4---v4.34.1/bin`。
- 绝不按裸名字运行 `lean` 或 `lake`：elan 放在 `PATH` 的代理会在运行时装机。Pi 先识别代理（真实路径位于 elan bin 目录，或同目录有 `elan`）并跳过，再只读 elan 的 `toolchains/` 目录。`LEAN_SYSROOT` 也先做同一检查，`LEAN_SYSROOT=$HOME/.elan` 会直接拒绝而不是探测代理。
- `lean --version` 与 `lake --version` 都必须报告正好 `v4.34.1`。上游只验证 lean，且对 lake 只检查存在性或退出码；Pi 额外要求两者来自同一工具链。
- 不运行 `mise`、`elan` 或任何下载器；缺失或版本不符以退出码 2 停止，且不写输出目录。
- `lean-toolchain` 仍按上游规则只接受 `v4.34.1`。

## 运行时

| 运行时 | 补丁方式 | 行为 |
| --- | --- | --- |
| Node 22.18–22.x / 23.6+ | `--import hook.mjs`（`module.registerHooks`） | 完整支持；worker 通过 `process.execArgv` 继承 |
| Bun 1.1.5+ | `--preload bun-plugin.mjs`（`Bun.plugin`） | 完整支持；Bun 1.4 没有 `registerHooks`，plugin 提供同样的补丁 |
| Deno 2.x | 无（不传 `--import`） | Deno 的 `registerHooks` 接受 hook 但不改写加载的源码；入口在检查 replay 之前就以退出码 2 拒绝，避免退回上游 mise。`--import` 在 2.4 前不存在，2.8.0–2.8.2 从它注册 hook 会死锁，所以不传；入口不静态导入 hook，每个 2.x 都能到达拒绝 |

Deno 的拒绝是显式的：入口打印一条说明并退出 2，不会静默执行未打补丁的上游代码。回放同样被拒绝；需要回放时用 Node 或 Bun。

## 验证

本机已下载并校验 Lean 4.34.1（`lean-4.34.1-linux.zip`，sha256 `3013aba0…`，与上游 `toolchain.ts` 固定值一致），真实运行了 live 套件。

- `node --test scripts/statechart-adapter.test.mjs`：18 pass / 0 fail / 3 skip。skip 为 Deno（未在 PATH）、真实 TLC 与 Pele 缓存用例；把 Deno 放进 PATH 后 Deno 用例单独通过。
- 打包快照上的 Lean 套件（`skills/statechart/scripts/test/`）：
  - `lean-cli.test.ts`：18 pass / 0 fail，含上游 POSIX launcher 用例。
  - `lean-deps` 10、`lean-steps` 8、`lean-view` 8、`lean-attribute` 9、`lean-render` 41：全部通过。
  - `LEAN_SYSROOT=lean-4.34.1-linux lean-live.test.ts`：18 pass / 0 fail；不设 `LEAN_SYSROOT` 时 18 skip，与上游一致。
- 真实工具链：
  - 真 Lean 4.34.1 + 真 Lake 5.0.0-src+5045d00 的 `demo.lean`：退出 0，写出四个文件。
  - 真 Lean 4.34.1 + 假 Lake 报告 `Lean version 4.32.2`：两个入口、两种查找方式都退出 2，stderr 为 `has lake for Lean v4.32.2, but statechart requires v4.34.1`，且不启动 `lean --run`、不写输出目录。
  - 真 Lean 4.34.1 分别经 `LEAN_SYSROOT`、真实 bin 目录（直接路径与符号链接目录）运行 `demo.lean`：都退出 0 并写出四个文件。
- mise 探针（review F1 的复现方式）：伪造只记录参数的 `mise`，清空 `LEAN_SYSROOT`/`STATECHART_LEAN_REPLAY`，PATH 中无 lean/lake。Node 与 Bun 的入口和 launcher 均退出 2、不写输出、mise 调用记录为空。把打包 launcher 临时换回上游原文后用例失败，确认能抓住回归。
- elan 代理探针（review F3 的复现方式）：伪造 `$ELAN_HOME/bin/{elan,lean,lake}`，三者记录每次调用并退出 1，项目 `lean-toolchain` 固定 `leanprover/lean4:v4.34.1`，`LEAN_SYSROOT`/`STATECHART_LEAN_REPLAY` 清空。Node 入口、打包 launcher 与 Bun 入口都退出 2，stderr 指出 elan 代理可能下载，调用记录为空。把 `patch.mjs` 换回上一版后同一用例失败，确认能抓住回归。
- elan 已安装工具链：伪造 `toolchains/leanprover--lean4---v4.34.1/bin` 后，Pi 只探测该目录的 lean/lake，不运行 elan 或代理。
- `LEAN_SYSROOT=$HOME/.elan` 探针：同一组代理经 `LEAN_SYSROOT` 指向时，Node 入口、launcher 与 Bun 都退出 2、stderr 指出代理可能下载、调用记录为空。把 `lake-tools.mjs` 换回上一版后该用例在 sysroot 分支失败，确认能抓住回归。
- Bun 1.4.4 replay：`Clean` 语料带 `--tactics` 时退出 0 并写出四个文件，`proof.mmd` 含 `induction n with`。
- `npm test`：44/44（新增 lean-render 与 lean-live 两项）；`npm run check:generate`：595/0 unmanaged；`upstream-manifest --check`：1101。

## 边界与未完成

- 本卡提交时的保真度快照里，`check:fidelity` 只在 `skills/poteto-mode/playbooks/eval.md`（52.17%）失败；后续卡 4 已补齐该 playbook，当前 `eval.md` 为 97.83%（`45/46`），不再是门禁失败项。整体与单文件结果以 0.15.51 验收记录的保真度一节为准。
- 原生 Windows 上的 Lean 解析与信号清理未实机验证。
- Deno 2.x 不支持本边界，入口在检查 replay 之前就显式拒绝：即使设置 `STATECHART_LEAN_REPLAY`，Deno 2.x 的入口或 launcher 运行也以退出码 2 结束，回放不可用。这是 Pi 的选择，不是上游 Deno 行为的回归。
