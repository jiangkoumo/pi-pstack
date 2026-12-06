### Eval

**You own the experiment design. Plan, blind, run, synthesize.** Scale the design to the change: skip full evals for mechanical fixes, and use only the controls that can change the merge decision.

**Non-negotiables for blinding:**

- No `eval`, `test`, `judge`, `experiment`, `rubric`, `score`, `compare`, `benchmark`, `candidate`, or `arena` in any directory, file, or prompt the candidate sees.
- The candidate prompt looks like an organic user request. State the goal, not the meta.
- No chain-eliciting cues. Don't ask the candidate to list which skills, principles, or files they applied. Ask for design notes generally and grade chain-following from code shape, not self-report.
- Sanitize directory and slug names. Use project-shaped names a user might pick.
- Don't tell the candidate other candidates exist.
- The judge can know it's judging but sees outputs by sanitized label only, never by model name.
- Comparing two variants: one judge scores both sets in a single pass on one scale, blind to which set each came from. For pairwise judging, swap A/B order across two passes (count order flips as ties) to cancel position bias, and check whether winners are simply longer (verbosity bias).

**Steps:**

1. **Frame and preregister.** Freeze the variants, tasks, grading checks, exclusion rule, and promote threshold before running. Pair the variant against an unmodified control arm on identical `(task, model)` cells. Add a negative-control task when the edit could over-trigger or bloat unrelated work. For multi-part edits, run an ablation (minimal subset or leave-one-out) so dead clauses do not ride along. Define deterministic behavioral checks first; write a 3-6 criterion rubric only for subjective dimensions a judge must score, and hold both back from candidates.
2. **Set up sanitized environments.** Per-candidate working dir with the variant in place. Plant any context an organic task would have: a project skeleton, the skills the candidate would naturally read.
3. **Author organic prompts.** Use what a user would type. No leakage of what's being measured. Pilot baseline once to rule out ceiling or floor effects before scaling up.
4. **Spawn N parallel candidates** on different models per the **arena** skill's Phase B. Each works in its own sanitized dir with the same prompt per `(task, model)` cell. Run `k >= 2` independent trials per cell when stochastic variance could flip the verdict (report spread or `pass^k`, and call gaps inside noise inconclusive). Pick each subagent's reasoning level for the job, per the Subagents section. An agent that only dispatches, polls, or packs results runs on its configured role seat at a low thinking level.
5. **Grade deterministically first, then spawn one blinded judge** from a vendor other than yours, per the **arena** skill's Phase C (skip the judge when deterministic checks decide the outcome). Judge sees outputs by sanitized label and the subjective rubric only. Never a model name.
6. **Verify manipulation adherence and zero contamination from transcripts, not self-report.** Read each candidate's Pi child transcript from `subagent({ action: "status", id: "<run>", options: { view: "transcript" } })`, or from the run's `sessionFile` and `steps[0].sessionFile`. Do not glob the sessions root or read another workspace's sessions; that crosses workspace boundaries and reads private chats from unrelated projects. Confirm treatment opened the variant and control never read sibling variants, git history, or other runs. Grade chain-following from the files really read plus output shape, never self-report. When dropouts or non-adherence occur, report intention-to-treat totals over all assigned runs before any per-protocol slice.
7. **Read every candidate output yourself** end to end. Compare to the judge's verdict. Disagreement means a model is biased or the rubric is ambiguous. When output quality is human-read prose or judgment, include blinded baseline-vs-variant pairs so the operator can judge quality directly. Synthesize.

**Reply:** variant under test, checks and rubric, per-candidate notes, judge's verdict (if run), blinded pairs (when prose or judgment matters), your synthesis, and a recommendation for whether to promote, trim, or reject the variant.

#### Pi adaptation

Adapted from pstack by Lauren Tan, Copyright (c) 2026 Lauren Tan, MIT. Source: pinned upstream commit `aa9d1dfec8a1e0a24e6cd71fb4f85d8ce66e75cb` (pstack 0.15.51); license: `LICENSES/pstack.txt` in the package root. The body above preserves the upstream steps with Cursor model and transcript terms replaced. These notes govern platform and authorization differences.

**Candidate isolation.** Create one sanitized directory per candidate, for example `/tmp/<project-shaped-name>/<human-label>/`, and pass it as the top-level `cwd` of that candidate's `subagent` call. Use one call per candidate in the same turn so they run concurrently. The directory name and every prompt must satisfy the blinding list above. Never reuse the repository path or another candidate's directory. Keep the frozen preregistration, control arm, and any ablation arms in separate directories under the same run root.

**Runner and judge roles.** Use the **arena** skill's configured seats: `pstack.poteto-agent` for implementation candidates, `pstack.prose-writer` for prose, and read-only `pstack.judgment-agent` or `pstack.strongest-agent` for the judge. Omit `model` from every `subagent` call and task item; roles bind through `/setup-pstack` and `agentOverrides`. Pi exposes thinking levels rather than Cursor's fast/standard speed, so set the seat's configured thinking and do not invent a speed argument or a hardcoded Cursor slug for a dispatch-only agent. Report when the configured judge shares the parent's model family instead of silently claiming independence, and say when no other-vendor seat is configured so the cross-vendor requirement could not be met. If delegation is unauthorized or pi-subagents is unavailable, run candidates sequentially, disclose that the run was not blind or independent, and do not report it as a valid experiment.

**Transcript resolution.** A child's transcript is the Pi session it persisted plus the pi-subagents artifacts for the parent workspace. Read it with `subagent({ action: "status", id: "<run>", options: { view: "transcript" } })`; when the run has completed, the status exposes `sessionFile`, and async workflow steps expose `steps[0].sessionFile`. The parent workspace also keeps `<PI_CODING_AGENT_SESSION_DIR or PI_CODING_AGENT_DIR>/sessions/--<cwd-slug>--/subagent-artifacts/<run-id>_<agent>_transcript.jsonl`. Use only the current workspace's directory. Never enumerate `sessions/*` or another project's sessions.

**Evidence and authority.** Keep the rubric, sanitized labels, and run ids in a local note under an operator-approved run directory. The judge sees outputs by label only; you read every output yourself. Do not commit, push, or open a PR as part of an eval. Deleting candidate directories or artifacts requires the operator's cleanup rules. Report the variant, rubric, per-candidate evidence, judge verdict, disagreement, synthesis, and promotion recommendation.
