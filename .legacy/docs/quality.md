# Codebase Quality Assessment: yt-dlp-web-ui

**Date:** 2026-03-17
**Assessor:** Forensic code review, no documentation provided
**Codebase:** Go backend + React/TypeScript frontend wrapping yt-dlp
**Commit:** e0ebe9a (master)

---

## 1. Code Organization — ADEQUATE

The backend uses a flat-ish package structure under `server/` with reasonable separation: `rpc/`, `rest/`, `internal/`, `middleware/`, `config/`, `logging/`, `archive/`, etc. The archive subsystem uses a clean domain/repository/service layering. The frontend follows a standard React pattern: `components/`, `hooks/`, `atoms/` (Jotai state), `lib/`, `types/`, `views/`.

**Problems:**
- Two parallel API surfaces (JSON-RPC over WebSocket AND REST) doing the same thing. `rpc/service.go` and `rest/service.go` duplicate core logic (Exec, ExecPlaylist, ExecLivestream, Running). Neither delegates to a shared service layer.
- `server/internal/` is a grab-bag: process management, memory DB, message queue, load balancer, worker pool, playlist detection, common types, and a generic Stack data structure all live in the same package. This is the "internal means I can dump anything here" anti-pattern.
- `server/archiver/` vs `server/archive/` — two packages with nearly identical names doing related things. `archiver` is a pub/sub bridge to `archive`. Confusing.
- The `Stack` generic data structure in `server/internal/stack.go` appears to be dead code — no usages found.
- The `LoadBalancer`, `Worker`, and `Pool` types in `server/internal/` also appear unused. The actual concurrency is handled by the `MessageQueue` with semaphores. Dead code.

## 2. Error Handling — POOR

### Go Backend
- **`process.go` panics on stdout/stderr pipe errors and cmd.Start failures (lines 122, 128, 133).** These are recoverable errors from spawning yt-dlp subprocesses. A network timeout, missing binary, or permission issue will crash the entire server. This is the most critical defect in the codebase.
- `server.go` panics on file logger creation failure (line 76) and message queue creation failure (line 110). Startup panics are more defensible but still rough.
- `openid/config.go` panics on OIDC provider initialization failure (line 23).
- `rest/handlers.go` lines 28 and 53: after `json.NewDecoder().Decode()` fails, execution continues (no return statement) — the handler proceeds with a zero-value `DownloadRequest`. Silent corruption.
- `memory_db.go` `Restore()` silently swallows all errors — file not found, decode failure, anything. No logging.
- `server.go` lines 100-102: database open failure is logged but execution continues. The server will crash later with nil pointer dereferences.
- The RPC service methods return `nil` for errors in many happy paths but the convention is inconsistent. `FreeSpace` returns `err` (which is nil on success) instead of explicit `nil`.
- `process.go` `Complete()` method uses a heuristic (`Percentage == "" && Speed == 0`) to decide whether to auto-archive. The code itself admits: `// TODO: it's not that deterministic :/`

### TypeScript Frontend
- The RPC client's `download()` method returns `void` (no error handling) for the non-playlist path. The `sendHTTP` promise is fire-and-forget.
- `SocketSubscriber.tsx` error handler has a syntax bug: the comma operator on lines 68-69 means `navigate('/error')` is a comma-separated expression, not a second statement in the callback. It still executes but it's accidental.
- `DownloadDialog.tsx` `sendUrlFormatSelection()` has no `.catch()` on the promise chain from `client.formats()`.

## 3. Test Coverage — CRITICAL

**Go:** 2 test files total, both in `server/internal/livestream/`:
- `livestream_test.go` — a single integration test that requires a real yt-dlp binary at `build/yt-dlp` and hits a live YouTube URL. It's not a unit test, it's a manual smoke test committed as a test. Uses `time.AfterFunc` with a 20-second timeout.
- `monitor_test.go` — empty file. Contains only the package declaration.

**TypeScript:** Zero test files. None. The only `.test.ts` in the tree is inside `node_modules` from a dependency.

**No test framework configured.** No `jest`, `vitest`, `testing-library`, or any test runner in `package.json`. No `go test` in CI. The CI workflows only build the Docker image — they don't run any tests.

Coverage estimate: <1%.

## 4. Type Safety — ADEQUATE

### Go
Go's type system does the heavy lifting. Types are defined correctly in `common_types.go`, `formats/types.go`, etc. JSON tags are present and consistent. The `Process` struct properly encapsulates both public state and private `*os.Process`.

**Problems:**
- `Pool.Push()` accepts `any` and immediately type-asserts to `*Worker` — a runtime panic waiting to happen if misused. Standard heap.Interface constraint.
- The RPC service uses `NoArgs struct{}` and `struct{}` as result types inconsistently.

### TypeScript
Types are well-defined in `frontend/src/types/index.ts`. Enums are used for `ProcessStatus` and `LiveStreamStatus`. The RPC response type is generic: `RPCResponse<T>`.

**Problems:**
- `RPCRequest.params` is typed as `any[]` — defeats the purpose of the type system for the most important interface.
- `RPCClient._socket$` is `WebSocketSubject<any>` — the WebSocket transport is entirely untyped.
- `isRPCResponse()` takes and returns `any` — this is the runtime type guard for all WebSocket messages.
- `observable.ts` error handlers are typed as `(err: any) => void`.

## 5. Code Smells — POOR

### TODO/FIXME/XXX/HACK Comments (23 found)
Notable:
- `// TODO: docs` x4 in `rpc/service.go` — methods shipped without documentation
- `// TODO: it's not that deterministic :/` — auto-archive heuristic known to be unreliable
- `//TODO: silly` — livestream monitoring hack
- `//TODO: check if using channels is stupid or not` — channels allocated but unused
- `//TODO: nil, wtf?` in `server/status/status.go` — passing nil where a value is expected
- `// XXX: overflows on 32 bit architectures` x4 in `openid/handler.go` — known bug on 32-bit, worked around with `Expires` instead of `MaxAge`
- `// a stupid package name...` — first line of `server/server.go`

### Dead Code
- `server/internal/stack.go` — generic Stack, no usages found
- `server/internal/balancer.go`, `pool.go`, `worker.go` — load balancer infrastructure, appears unused (concurrency handled by MessageQueue semaphores)
- `memDbEvents` channel in `memory_db.go` — global channel, only used by `EventListener()`
- Commented-out code blocks in `monitor.go` (lines 61-64), `process.go` (lines 201-206), `livestream.go` (lines 116, 138-139)

### Duplication
- `rpc/service.go` Exec and `rest/service.go` Exec are nearly identical implementations
- `rpc/service.go` and `rest/service.go` both construct `Process` structs the same way
- `ClearCompleted` deletes unconditionally in its `removeFunc` (calls `p.Kill()` even for completed processes that have no running subprocess), despite the status check

### Complexity
- `DownloadDialog.tsx` is a 412-line monolith component with 12+ pieces of state, complex conditional grid sizing logic (lines 282-289: a 4-branch ternary for grid width), and mixed concerns (URL parsing, format selection, file upload, template management).

## 6. Dependency Health — ADEQUATE

### Go (go.mod) — 12 direct dependencies, 10 indirect
- Go 1.24 — current
- `modernc.org/sqlite v1.34.5` — pure Go SQLite, reasonable choice for single-binary deployment
- `github.com/asaskevich/EventBus v0.0.0-20200907212545` — **last commit 2020**, pre-module era commit hash. Abandoned dependency.
- `github.com/gorilla/websocket v1.5.3` — gorilla project is archived/in maintenance mode
- `github.com/robfig/cron/v3 v3.0.0` — stable, no concerns
- All other deps are reasonably current

### Frontend (package.json) — 11 direct dependencies, 10 devDependencies
- React 19, MUI 6, Vite 6 — all current
- `fp-ts ^2.16.5` — functional programming library used for exactly one thing: `Option` type in a few atoms and `pipe` in one utility function. Massive dependency for trivial usage.
- `rxjs ^7.8.1` — used for WebSocket management. Reasonable but heavy for the actual usage (one WebSocket subject, one timer).
- `jotai ^2.10.3` — lightweight state management, good choice
- `react-router-dom ^6.23.1` — v6, not v7. Fine.

## 7. Naming Issues — POOR

### Misspellings in Code (confirmed in source)
- **`Progess`** — RPC method name (line 89 of `rpc/service.go`). This is a public API method name. The misspelling is baked into the JSON-RPC protocol. Renaming it would be a breaking change.
- **`succesfully`** — appears in 3 log messages across `rpc/service.go` and `openid/handler.go`
- **`completition`** — appears in 4 comments across livestream package
- **`compontent`** — in `frontend/package.json` description
- **`destryoing`**, **`presonal`** — in README.md
- **`sucessfully`** — in `server.go` line 305 (yet another variant of the misspelling)
- **`flattned`** — in `rpc/service.go` comment (line 240)

### Naming Inconsistencies
- Go uses `Url` field name (not `URL`) in `Process` struct, but `URL` in `DownloadRequest` and `DownloadInfo`
- Go JSON tag `process_status` maps to TypeScript `process_status` (snake_case crossing language boundary — actually consistent, but unusual for Go)
- `MemoryDB` called `mdb` in server.go but `db` in rpc/service.go
- Comment on line 99 of `rpc/service.go` says "Progess retrieves available format" — copy-paste error from line 88, wrong description for `Formats` method

## 8. Architectural Debt — POOR

### RPC-over-WebSocket Polling
The frontend opens a WebSocket, then uses `timer(0, rpcPollingTime)` (default 1000ms) to send `Service.Running` requests every second. The server responds with the full list of all processes. This is polling over WebSocket — the worst of both worlds. The WebSocket provides no server-push benefit; it's used as a persistent HTTP connection with client-initiated request/response.

The server already has an `ObservableLogger` with SSE support and an EventBus. Server-push for download progress is the obvious architecture but was never implemented.

### Dual API Surface
JSON-RPC (over WebSocket and HTTP POST) and REST API coexist with duplicated logic. The REST API has proper context propagation; the RPC service ignores context entirely. Neither is complete — the RPC surface has more methods, the REST surface has cookies/templates/version endpoints the RPC lacks.

### Memory DB vs SQLite Split
In-memory state (`MemoryDB`) holds active downloads with gob serialization for persistence. SQLite holds templates, archives, and subscriptions. The split is logical for the hot-path (active downloads need fast concurrent access) but the persistence mechanism (gob-encoded flat file) is fragile — no ACID guarantees, no recovery from partial writes, and the `Persist()` method can silently produce corrupt files if the process is killed mid-write.

### Global Singleton Config
`config.Instance()` is a sync.Once singleton accessed from everywhere. Not testable, not injectable. The `Instance()` function also has a subtle bug: it checks `instance == nil` before the `Once.Do` — this is technically safe in practice because the `nil` check and `Once.Do` are both called from the same goroutine during init, but it's the wrong pattern (the nil check is redundant with sync.Once and misleading).

### Process Management
Processes are spawned as OS subprocesses with `Setpgid: true` and killed via `syscall.Kill(-pgid, SIGTERM)`. This is Linux-specific (won't work on Windows/macOS without modification). The `Process.Start()` method panics on pipe creation failures, meaning a transient OS error kills the entire server.

## 9. Build and CI — ADEQUATE

### Dockerfile
- Multi-stage build: Node (pnpm) -> Go -> Python/Alpine runtime. Correct pattern.
- **`ENV JWT_SECRET=secret`** — hardcoded default JWT secret in the Docker image. Any deployment that doesn't override this environment variable has no authentication security whatsoever.
- `pip install` with extras is done at runtime image build — large install, no caching optimization.
- No health check defined.
- `COPY . .` in both stages copies the entire repo including `.git/` — wasteful, needs `.dockerignore`.

### GitHub Actions
- `docker-publish.yml` — builds multi-arch (amd64/arm64), signs with cosign. Reasonably well set up. Pinned action versions by SHA.
- `test-container.yml` — only builds the Docker image on PRs. Does not run it, does not run tests. This is a build-check, not a test.
- **No linting workflow.** No `golangci-lint`, no `eslint`, no `prettier`, no `tsc --noEmit`.
- **No test workflow.** Not even `go test ./...`.

### Makefile
Functional but minimal. No lint targets, no test targets.

### .gitignore
Reasonable coverage. Includes `.env`, `*.db`, `session.dat`, `cookies.txt`, build artifacts.

## 10. Documentation State — CRITICAL

### README
The README is not documentation. It's a political statement about AI-generated code and a migration notice to a self-hosted Gitea instance. Zero information about the project, installation, configuration, API, or usage.

### Code Comments
- Method comments in `rpc/service.go` are minimal and sometimes wrong (line 99: copy-paste error)
- 4 RPC methods have only `// TODO: docs`
- `server/server.go` line 1: `// a stupid package name...`
- The `Process.Start()` method has a comment acknowledging the JSON parsing approach is "not perfect: quotes are not escaped properly"

### OpenAPI Spec
Exists at `openapi/openapi.json` but is severely incomplete:
- Only 2 endpoints documented (`/exec` POST, `/running` GET) out of 15+ actual endpoints
- Contact email is `apiteam@swagger.io` (template default never changed)
- License listed as Apache 2.0 but the actual project license is GPL-3.0
- Tag description says "Everything about your Pets" (Swagger Petstore template leftover)
- Version "1.0.11" doesn't match the app version "3.2.6"

## 11. Go-specific Issues — POOR

### Goroutine Leaks
- `produceLogs()` in `process.go` (line 154): launches a goroutine inside a goroutine. The inner goroutine writes to `logs` channel but nothing guarantees the channel is drained after the context is cancelled. If `cmd.Wait()` returns before all stdout is consumed, the inner goroutine blocks forever on `logs <- scanner.Bytes()`.
- `Worker.Work()` in `worker.go`: infinite loop with no cancellation mechanism. Workers are goroutines that run forever. If the load balancer (which appears unused anyway) were to be torn down, workers would leak.
- `mdb.EventListener()` in `memory_db.go`: blocks forever on `memDbEvents` channel. No context, no shutdown signal.
- `autoPersist()` in `server.go`: `for { time.Sleep(...) }` — no cancellation, runs until process death.

### Mutex Usage
`MemoryDB` uses `sync.RWMutex` correctly for read/write separation. However, `Persist()` calls `All()` (which acquires RLock), then acquires its own RLock — this is fine (RLocks are reentrant in Go) but the two separate lock acquisitions mean the data could change between them.

### Context Propagation
- RPC service methods accept no `context.Context` — the JSON-RPC framework doesn't pass it.
- REST service methods properly accept `context.Context` but only `Running()` actually uses it.
- `context.TODO()` used in 2 places in `server.go` — acknowledged technical debt.
- `context.Background()` used for semaphore acquisition in message queue consumers — means downloads can never be cancelled via context.

### Data Race
`Monitor.streams` map in `livestream/monitor.go` is accessed from multiple goroutines (`Add`, `Remove`, `Status`, `Schedule`) with no synchronization. This is a data race.

## 12. Frontend-specific Issues — ADEQUATE

### React Anti-patterns
- `DownloadDialog.tsx`: 12+ `useState` calls in a single component. Should be decomposed or use a reducer.
- `SocketSubscriber.tsx` line 31: `useMemo(() => client.socket$.pipe(take(1)), [])` — empty dependency array means the memoized value never updates even if `client` changes. Intentional but fragile.
- `SocketSubscriber.tsx`: renders `null` — it's a side-effect-only component. Effects should live in a provider or custom hook, not a phantom component.

### Memory Leaks
- The `useSubscription` hook properly unsubscribes on cleanup. Good.
- `SocketSubscriber.tsx` line 35: `socketOnce$.subscribe()` inside a `useEffect` — the subscription is NOT cleaned up. If the effect re-runs (connected changes), a new subscription is created without unsubscribing the old one.
- The WebSocket connection (via rxjs `webSocket`) is created in a Jotai atom. There's no cleanup mechanism — the WebSocket lives for the lifetime of the application. Acceptable for this use case.

### State Management
The mix of Jotai atoms, rxjs observables, and fp-ts Option types for what is fundamentally a simple state management problem (list of downloads, connection status, settings) adds unnecessary conceptual overhead. `fp-ts` is used in exactly 2 files for `Option<T>` wrapping — a massive dependency for `Some | None` semantics.

---

## Summary Grades

| Area | Grade |
|------|-------|
| Code Organization | ADEQUATE |
| Error Handling | POOR |
| Test Coverage | CRITICAL |
| Type Safety | ADEQUATE |
| Code Smells | POOR |
| Dependency Health | ADEQUATE |
| Naming Issues | POOR |
| Architectural Debt | POOR |
| Build and CI | ADEQUATE |
| Documentation State | CRITICAL |
| Go-specific Issues | POOR |
| Frontend-specific Issues | ADEQUATE |

**Overall: POOR.** The codebase is a functional solo-developer project that works but was never hardened. The two critical areas (zero tests, zero documentation) make it risky to modify. The panics in `process.go` are the highest-priority fix — they can crash the entire server from user input. The misspelled `Progess` RPC method is a permanent API wart. The dual RPC+REST surface with duplicated logic is the biggest structural debt. The polling-over-WebSocket pattern undermines the purpose of the WebSocket connection.

### Priority Fixes (if this codebase is to be maintained)

1. **Replace panics in `process.go` with error returns.** Server-crashing on yt-dlp spawn failure is unacceptable.
2. **Fix missing `return` after decode errors in `rest/handlers.go` lines 28 and 53.** Silent request corruption.
3. **Add mutex to `livestream/monitor.go` `streams` map.** Active data race.
4. **Change `ENV JWT_SECRET=secret` in Dockerfile.** Remove the default or fail-closed if unset.
5. **Fix `rest/handlers.go` Exec/ExecPlaylist missing return after decode error.** Requests proceed with zero-value structs on parse failure.
