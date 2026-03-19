# Overnight Codebase Repair: Orchestration Plan

> **For agentic workers:** REQUIRED: This plan describes an orchestration system, not a single implementation. The coordinator agent executes this plan directly. Workers execute tasks from the task registry.

**Goal:** Repair the yt-dlp-web-ui codebase overnight using a coordinator agent that manages 0-5 parallel worker agents, merging their work through a three-layer verification gate.

**Architecture:** Coordinator owns a task registry and dispatches workers into isolated git worktrees. Each completed task is merged into an integration branch and verified (build, static analysis, architectural conformance). Failed merges trigger re-tasking up to 3 times. `arch/docs/` is read-only policy — enforced by prompt instruction and merge-time diff check.

**Base commit:** e0ebe9a

---

## System Components

### 1. Integration Branch

```bash
git checkout -b integration e0ebe9a
```

All verified work merges here. This branch is the deliverable for morning review.

### 2. Task Registry

File: `task-registry.md` in project root. The coordinator reads and updates this file as the single source of truth. Structure defined below.

### 3. Run Report

File: `run-report.md` in project root. Append-only log of every coordinator action: task assignments, merge attempts, gate results, retries, failures.

### 4. Coordinator Agent

Long-lived agent. Responsibilities:

- [ ] **Step 1: Initialize**
  - Create `integration` branch from `e0ebe9a`
  - Read `task-registry.md`
  - Read `run-report.md` (create if absent)
  - Read all files under `arch/docs/` to establish architectural context

- [ ] **Step 2: Main Loop**

  ```
  WHILE pending or in-progress tasks exist:
    1. Compute available_tasks:
       - status == pending
       - all dependencies are complete
       - no file overlap with in-progress tasks' target files
    2. Compute workers_needed = min(len(available_tasks), 5)
    3. Compute to_spawn = workers_needed - count(in-progress tasks)
    4. For each to_spawn:
       a. Pick highest-priority available task (Phase 0 > 1 > 2 > 3)
       b. Set task status = in-progress, assign agent name
       c. Dispatch worker agent (see Worker Agent section)
    5. Wait for next agent completion notification
    6. Run Verification Gate on completed work
    7. Update task registry and run report
    8. IF task failed and attempts < 3: re-task
    9. IF task failed and attempts >= 3: mark uncompletable
    10. IF dependency marked uncompletable: cascade to dependents
  ```

- [ ] **Step 3: Completion**
  - Write final summary to `run-report.md`
  - List: completed tasks, uncompletable tasks, integration branch status

### 5. Worker Agents

Dispatched by coordinator via Agent tool with:
- `isolation: "worktree"` — each worker gets its own git worktree
- `mode: "bypassPermissions"` — workers need to edit files freely
- `run_in_background: true` — coordinator continues managing other workers

Worker prompt template:

```
You are a code repair agent working on the yt-dlp-web-ui project.

TASK: {task_description}

FILES TO MODIFY:
{file_list}

CONSTRAINTS:
- Do NOT modify any file under arch/docs/. These are read-only policy documents.
- Do NOT modify task-registry.md or run-report.md.
- Work ONLY on the files listed above unless you discover a necessary adjacent change.
- If you need to change a file not listed, document why in your commit message.
- Make a single commit with a clear message describing the change.
- Build verification: run `go build ./...` before committing if you changed Go files.

{failure_context if retry}

ATTEMPT: {n} of 3
```

On retry, append to the prompt:

```
PREVIOUS FAILURE:
Gate: {which gate failed}
Error: {error output}
Fix the issue identified above. Do not repeat the same approach.
```

### 6. Verification Gate

Run by the coordinator after merging a worker's branch into `integration`.

#### Layer 1: Build Gate

```bash
# In the distrobox build environment:
distrobox enter yt-dlp-build -- bash -lc "
  cd {project_dir} &&
  ~/go/bin/go1.24.5 build ./... 2>&1
"

# Frontend (only if frontend files changed):
distrobox enter yt-dlp-build -- bash -lc "
  cd {project_dir}/frontend &&
  pnpm build 2>&1
"
```

PASS: exit code 0
FAIL: revert merge, capture error output for retry context

#### Layer 2: Static Analysis Gate

```bash
# Go vet
distrobox enter yt-dlp-build -- bash -lc "
  cd {project_dir} &&
  ~/go/bin/go1.24.5 vet ./... 2>&1
"
```

Plus custom lint checks (run via grep/bash):

```bash
# No panics outside main.go
grep -rn 'panic(' server/ --include='*.go' | grep -v '_test.go' | grep -v 'main.go'

# No os.Remove without path validation in filebrowser
# (after the fix task, this should find zero matches of raw os.Remove)

# No AllowedOrigins: ["*"] with AllowCredentials: true
grep -A5 'AllowedOrigins' server/server.go | grep -c 'AllowCredentials.*true'

# No files under arch/ modified
git diff --name-only integration~1..integration | grep '^arch/' | wc -l
```

PASS: all checks return expected values
FAIL: revert merge, capture violations for retry context

#### Layer 3: Architectural Conformance Gate

Dispatch a lightweight agent (haiku model for speed) with:

```
You are an architectural conformance checker.

DIFF:
{git diff integration~1..integration}

ARCHITECTURAL DOCUMENTS:
{contents of all files in arch/docs/}

Answer these three questions:
1. Does this change CONTRADICT any architectural decision in these documents? (YES/NO + citation)
2. Does this change CONTRADICT any stated requirement? (YES/NO + citation)
3. Does this change introduce a pattern NOT covered by these documents? (YES with description / NO)

If all NO: respond with exactly "PASS"
If any YES to Q1 or Q2: respond with exactly "FAIL: {reason}"
If only Q3 is YES: respond with exactly "WARN: {description}"
```

PASS/WARN: keep merge (WARN logged to run report)
FAIL: revert merge, capture reason for retry context

### 7. Merge Procedure

```bash
# Coordinator runs this sequence for each completed worker:
git checkout integration
git merge --no-ff {worker_branch} -m "merge: {task_id} - {task_description}"

# If merge conflict:
#   - This counts as a gate failure
#   - Revert: git merge --abort
#   - Log conflict details for retry

# If merge succeeds:
#   - Run Layer 1, 2, 3 gates
#   - If any FAIL: git reset --hard HEAD~1 (revert the merge commit)
```

---

## Task Registry Format

File: `task-registry.md`

```markdown
# Task Registry

## Summary
- Total: {n}
- Complete: {n}
- In Progress: {n}
- Pending: {n}
- Uncompletable: {n}

## Tasks

### TASK-001
- **Description:** Replace panics in process.go with error returns
- **Phase:** 0
- **Files:** server/internal/process.go
- **Dependencies:** none
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
- **Failure Log:**
```

The coordinator updates this file after every state change.

---

## Run Report Format

File: `run-report.md`

```markdown
# Overnight Repair Run Report

**Started:** {ISO 8601 timestamp}
**Base commit:** e0ebe9a
**Integration branch:** integration

## Event Log

| Time | Event | Task | Agent | Detail |
|------|-------|------|-------|--------|
| HH:MM | assigned | TASK-001 | worker-1 | attempt 1 |
| HH:MM | completed | TASK-001 | worker-1 | branch: worktree-xxx |
| HH:MM | gate-pass | TASK-001 | — | build OK, lint OK, conform OK |
| HH:MM | merged | TASK-001 | — | integration@{sha} |
| HH:MM | gate-fail | TASK-003 | — | Layer 2: panic found in process.go:45 |
| HH:MM | retasked | TASK-003 | worker-2 | attempt 2, reason: lint failure |

## Final Summary

**Completed:** {list}
**Uncompletable:** {list with reasons}
**Integration branch:** {final sha}
**Total merges:** {n}
**Total reverts:** {n}
```

---

## Failure Modes and Recovery

| Failure | Coordinator Response |
|---------|---------------------|
| Merge conflict | Treat as gate failure. Revert, retry. On retry, worker gets conflict context. |
| Build failure | Revert merge. Re-task with build error output. |
| Lint violation | Revert merge. Re-task with violation details. |
| Conformance FAIL | Revert merge. Re-task with architectural citation. |
| Conformance WARN | Keep merge. Log warning for morning review. |
| Worker timeout (>30 min) | Mark attempt failed. Re-task or mark uncompletable. |
| 3 failed attempts | Mark uncompletable. Cascade to dependents. Move on. |
| All tasks done/uncompletable | Write final summary. Stop. |
| `arch/docs/` modified in diff | Immediate gate FAIL. Revert. Re-task with explicit warning. |
| `task-registry.md` modified in diff | Immediate gate FAIL. Revert. Re-task with explicit warning. |

---

## Startup Sequence

1. Ensure build toolchain is available (distrobox, container, or local Go/Node/pnpm)
2. Create `integration` branch from the base commit
3. Verify `arch/docs/` exists (create with forensic analysis docs if needed)
4. Create or validate `task-registry.md`
5. Create empty `run-report.md`
6. Enter main loop

## Launching the Coordinator

For unattended overnight runs, the coordinator MUST be launched with permissions bypassed:

```bash
claude --dangerously-skip-permissions --print-cost \
  'You are the coordinator agent. Read docs/superpowers/plans/2026-03-17-overnight-repair-orchestration.md for your instructions. Read task-registry.md for your task list. Begin the main loop.'
```

Without `--dangerously-skip-permissions`, every tool call from every worker agent will prompt for approval, defeating the purpose of an unattended run.
