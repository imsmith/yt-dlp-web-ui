# yt-dlp-web-ui: Post-Acquisition Technical Codebase Analysis

**Date:** 2026-03-17
**Version:** 3.2.6 (per package.json / hardcoded RPC version)
**Commit:** e0ebe9a (master)
**Repository:** github.com/imsmith/yt-dlp-web-ui/v3 (forked from marcopiovanello)
**Context:** Prior maintainer departed. No documentation exists. This analysis is derived entirely from reading the source code.

---

## Table of Contents

1. [Architecture](#1-architecture)
2. [Concept of Operations](#2-concept-of-operations)
3. [Security Issues](#3-security-issues)
4. [Quality Issues](#4-quality-issues)
5. [Roadmap for Improvements](#5-roadmap-for-improvements)

---

## 1. Architecture

### 1.1 System Overview

A self-hosted web application providing a browser-based UI for yt-dlp, the command-line video downloader. Ships as a single Go binary with an embedded React SPA. The server orchestrates yt-dlp child processes, tracks their progress, and exposes state to the browser via three parallel communication channels.

### 1.2 Technology Stack

| Layer | Technology |
|-------|-----------|
| Backend | Go 1.24, chi router, net/rpc/jsonrpc, gorilla/websocket, modernc.org/sqlite (pure Go) |
| Frontend | React 19, TypeScript, MUI 6, Jotai (state), RxJS (WebSocket), fp-ts (functional utils), Vite 6 |
| Database | SQLite (templates, archive, subscriptions) + gob-serialized flat files (session state) |
| External | yt-dlp (subprocess), ffmpeg (via yt-dlp), Twitch Helix API, OpenID Connect |
| Deployment | Docker (Python 3.13 Alpine), single binary, optional reverse proxy |

### 1.3 Backend Package Map

```
main.go                    Entry point, CLI flags, go:embed frontend
server/
  server.go                HTTP server, router, lifecycle, graceful shutdown
  config/                  Singleton config: CLI flags + YAML merge
  internal/                Core domain (overloaded package):
    process.go               yt-dlp subprocess wrapper
    memory_db.go             In-memory process store (sync.RWMutex map)
    message_queue.go         EventBus-based job queue with semaphore
    playlist.go              Playlist detection and splitting
    common_types.go          Shared types (DownloadRequest, DownloadProgress, etc.)
    balancer.go, pool.go     DEAD CODE — unused load balancer
    worker.go, stack.go      DEAD CODE — unused worker pool and generic stack
    livestream/              Livestream monitor (wait-for-live, then download)
  rpc/                     JSON-RPC service (WebSocket + HTTP POST handlers)
  rest/                    REST API v1 (duplicates some RPC functionality)
  archive/                 Archive domain (DDD layering: domain/repository/service/rest)
  archiver/                EventBus bridge: auto-archives completed downloads
  subscription/            Cron-based channel monitoring (DDD layering)
  twitch/                  Twitch Helix API client, OAuth2, stream monitor
  filebrowser/             File listing, download, delete, video serving
  middleware/              JWT validation, CORS, auth dispatcher
  openid/                  OpenID Connect integration
  user/                    Login/logout handlers
  logging/                 Observable logger, file rotation, WebSocket/SSE streaming
  status/                  Aggregate process status endpoint
  formats/                 yt-dlp format parsing
  updater/                 yt-dlp binary self-update
  sys/                     Unix filesystem: free space, directory tree
  dbutil/                  SQLite migrations and seed data
  cli/                     ANSI color constants
```

### 1.4 Frontend Structure

```
frontend/src/
  App.tsx, Layout.tsx       Jotai Provider, hash router, shell layout
  router.tsx                Lazy-loaded routes
  lib/
    rpcClient.ts            RPCClient class: WebSocket (rxjs) + HTTP POST
    httpClient.ts           fp-ts TaskEither wrapper around fetch
    i18n.ts                 YAML-based translation singleton
  atoms/                    Jotai state atoms (settings, downloads, rpc, status, ui, etc.)
  hooks/                    useRPC, useI18n, useFetch, useSubscription, useToast
  views/                    Home, Settings, Archive, Filebrowser, Subscriptions,
                            Livestream, Twitch, Terminal, Login
  components/               UI components (50+)
  types/                    TypeScript type definitions
```

### 1.5 Communication Architecture

Three parallel channels between frontend and backend:

| Channel | Transport | Used For |
|---------|-----------|----------|
| WebSocket JSON-RPC | `ws://.../rpc/ws` | Polling `Service.Running` every 1s (client-initiated, not server-push) |
| HTTP POST JSON-RPC | `POST /rpc/http` | All command operations (download, kill, formats, etc.) |
| REST API | Various `/api/v1/*`, `/archive/*`, etc. | Templates, cookies, version, archive, subscriptions, filebrowser, Twitch |

The WebSocket is not used for server-push. The frontend opens a WebSocket, then polls it on a timer. This is HTTP semantics over WebSocket transport — the overhead of WebSocket with none of the benefits.

### 1.6 Data Architecture

**In-Memory (hot path):**
- `MemoryDB`: `sync.RWMutex`-protected `map[string]*Process` — all active downloads
- Serialized to `session.dat` (gob) every 5 minutes and on shutdown
- Restored on startup; incomplete downloads re-queued

**SQLite (cold storage):**
- `templates`: saved yt-dlp argument presets
- `archive`: completed download history with metadata
- `subscriptions`: URL + cron expression pairs

**Flat files:**
- `livestreams.dat`: gob-encoded URL list
- `twitch-monitor.dat`: gob-encoded username list
- `archive.txt`: yt-dlp native download archive (deduplication)
- `cookies.txt`: Netscape cookie file for authenticated sites

### 1.7 Concurrency Model

Startup spawns 11+ long-lived goroutines: EventBus consumers, MemoryDB event listener, livestream scheduler, Twitch monitor, cron task spawner, graceful shutdown handler, auto-persist timer, and optional log rotation. Each download spawns additional goroutines for stdout/stderr parsing.

Download concurrency is bounded by a weighted semaphore (default 2, configurable via `--qs`). Livestream downloads bypass this semaphore entirely.

### 1.8 Configuration Precedence

```
Hardcoded defaults → Environment variables (USERNAME/PASSWORD only) → CLI flags → YAML config file
```

YAML wins over CLI flags. This is the opposite of typical convention and is acknowledged as a TODO in the source.

---

## 2. Concept of Operations

### 2.1 Core Workflow: Download a Video

1. User enters URL in the browser UI
2. Frontend sends JSON-RPC `Service.Exec` via HTTP POST to `/rpc/http`
3. Backend creates a `Process`, stores it in `MemoryDB`, publishes to `MessageQueue`
4. EventBus dispatches to two async subscribers:
   - **downloadConsumer**: acquires semaphore slot, spawns `yt-dlp` subprocess, parses stdout for progress
   - **metadataSubscriber**: spawns separate `yt-dlp -J` for metadata (title, thumbnail, etc.)
5. Frontend polls `Service.Running` via WebSocket every 1 second, receives full process list
6. On completion: process marked complete, optionally auto-archived to SQLite
7. User can browse/download/delete completed files via filebrowser

### 2.2 Playlist Downloads

Frontend detects playlist checkbox, calls `Service.ExecPlaylist`. Backend runs `yt-dlp --flat-playlist -J` to enumerate entries, then creates individual `Process` objects for each, staggering `CreatedAt` by 10ms for sort ordering.

### 2.3 Livestream Monitoring

Spawns `yt-dlp --wait-for-video 30 --simulate` which polls the stream URL every 30 seconds. When the stream goes live, the simulate process exits and the monitor creates a real download `Process` with `--downloader ffmpeg --no-part`.

### 2.4 Twitch Integration

OAuth2 client credentials against Twitch Helix API. Polls monitored usernames on a configurable interval (default 5 minutes). On state transition (offline → live), triggers a livestream download.

### 2.5 Subscriptions

Cron-scheduled channel monitoring. Each subscription runs `yt-dlp -I1 --flat-playlist --print webpage_url` to get the latest video URL, checks it against `archive.txt` for deduplication, and queues a download if new.

### 2.6 Persistence and Recovery

Session state persisted every 5 minutes to gob-encoded flat files. On crash between persists, up to 5 minutes of state is lost. Active yt-dlp subprocess PIDs are not persisted — orphaned on crash. Twitch `lastState` is not persisted — restart may re-trigger downloads for already-captured streams.

---

## 3. Security Issues

### 3.1 Critical Findings

**S-1: Authentication is OFF by default.**
`RequireAuth` defaults to `false`. Without explicitly enabling it, every endpoint is unauthenticated. This is a tool that executes system commands.
*Files: `main.go:61`, `server/middleware/utils.go`*

**S-2: JWT signing key can be empty.**
`JWT_SECRET` comes from `os.Getenv()`. If unset, the signing key is `[]byte("")`. Tokens signed with an empty key can be forged by anyone. The Dockerfile sets `JWT_SECRET=secret` as a default.
*Files: `server/middleware/jwt.go:18`, `Dockerfile:41`*

**S-3: Command injection via yt-dlp parameters.**
User-supplied `Params []string` are passed directly as yt-dlp arguments. The sanitization regex blocks `${` and `&&` — neither of which is relevant since `exec.Command` doesn't invoke a shell. Dangerous yt-dlp flags are NOT blocked: `--exec` (arbitrary shell commands), `--config-location`, `--batch-file`, `--cookies-from-browser`. The code adds `--no-exec` to base params, but user params are appended after and may override it.
*File: `server/internal/process.go:67-71`*

**S-4: Arbitrary file deletion.**
`DeleteFile` handler passes user-supplied `Path` directly to `os.Remove()` with zero validation. Any file the process can write can be deleted.
*File: `server/filebrowser/handlers.go:120-135`*

**S-5: CORS allows all origins with credentials.**
`AllowOriginFunc` returns `true` unconditionally with `AllowCredentials: true`. Any webpage on the internet can make credentialed cross-origin requests to this server.
*File: `server/server.go:183-197`*

### 3.2 High Findings

| ID | Finding | File |
|----|---------|------|
| S-6 | JWT token passed in URL query string (leaks to logs, history, referrers) | `middleware/jwt.go:45-48` |
| S-7 | `/status` endpoint has NO auth middleware even when auth is enabled | `server.go:248` |
| S-8 | Path traversal in `ListDownloaded` via unvalidated `SubDir` parameter | `filebrowser/handlers.go:90` |
| S-9 | User-controlled output path (`DownloadRequest.Path`) not validated against download root | `process.go:82-84` |
| S-10 | All WebSocket upgraders accept all origins (`CheckOrigin` returns `true`) | `rpc/handlers.go:10-13` |
| S-11 | No secret management — all credentials in plaintext YAML or env vars | Multiple |

### 3.3 Medium Findings

| ID | Finding |
|----|---------|
| S-12 | 30-day JWT tokens with no revocation mechanism |
| S-13 | Logout handler clears a cookie that the auth middleware never reads (logout is cosmetic) |
| S-14 | OIDC cookie `Secure` flag depends on `r.TLS != nil` — fails behind reverse proxy |
| S-15 | `SendFile`/`DownloadFile` path check uses `strings.Contains` (substring) instead of `strings.HasPrefix` (prefix) |
| S-16 | No rate limiting on any endpoint including login |
| S-17 | Credentials visible in `/proc/<pid>/cmdline` when passed via CLI flags |

### 3.4 Positive Finding

All SQL queries use parameterized placeholders. No SQL injection vectors found.

---

## 4. Quality Issues

### 4.1 Test Coverage: CRITICAL

**Go:** 2 test files, both in `server/internal/livestream/`. One is empty. The other requires a live YouTube URL and a pre-built yt-dlp binary — it's a manual smoke test committed as a test file.

**TypeScript:** Zero test files. No test framework configured. No jest, vitest, or testing-library in package.json.

**CI:** GitHub Actions workflows only build the Docker image. No tests are executed.

**Estimated coverage: <1%.**

### 4.2 Error Handling: POOR

- `Process.Start()` calls `panic()` on stdout/stderr pipe errors and `cmd.Start()` failures. A missing yt-dlp binary, permission error, or transient OS issue crashes the server.
- `StatusErrored` is defined as a constant but **never assigned anywhere**. Failed downloads transition to `StatusCompleted`. There is no error state in the download lifecycle.
- `rest/handlers.go`: after JSON decode failure, execution continues with zero-value structs (missing `return` after error).
- `MemoryDB.Restore()` silently swallows all errors.
- `server.go`: database open failure is logged but execution continues — deferred nil pointer crash.
- Subscription `errors` channel is written to but never read — blocks forever on error.
- `CronTaskRunner.Recoverer()` calls `panic("unimplemented")`.

### 4.3 Documentation: CRITICAL

- README is a political statement about AI code, not documentation.
- OpenAPI spec is a Swagger Petstore template with 2 of 15+ endpoints. Contact email: `apiteam@swagger.io`. Tag description: "Everything about your Pets".
- 23 TODO/FIXME/XXX comments in the source, including `// a stupid package name...` as the first line of `server.go`.

### 4.4 Architectural Debt: POOR

- **Dual API surface**: JSON-RPC and REST coexist with duplicated logic in `rpc/service.go` and `rest/service.go`. Neither is complete.
- **Polling over WebSocket**: Client opens WebSocket then polls it every second. No server-push despite the infrastructure existing (EventBus, ObservableLogger with SSE).
- **Dead code**: `balancer.go`, `pool.go`, `worker.go` — unused load balancer. Frontend `SubscriptionService` commented out. `latestCliArgumentsState` atom is stored but never used.
- **Overloaded `internal/` package**: process management, memory DB, message queue, playlist detection, common types, and dead load balancer code all in one package.

### 4.5 Data Races

1. `Process` struct fields (`Progress`, `Info`, `Output`) mutated by goroutines without synchronization. MemoryDB mutex protects only map operations, not struct contents.
2. `livestream/Monitor.streams` map accessed from multiple goroutines with no mutex.
3. `formats/ParseURL`: shared `decodingError` variable written by concurrent goroutines.

### 4.6 Naming Defects

- **`Progess`** — misspelled RPC method name, baked into the JSON-RPC protocol. Breaking change to fix.
- **`succesfully`** / **`sucessfully`** — two different misspellings across log messages.
- **`completition`**, **`compontent`**, **`flattned`** — throughout comments and metadata.

### 4.7 Frontend Quality

- `DownloadDialog.tsx` is a 412-line monolith with 12+ useState calls. Developer comment: "NEED ABSOLUTELY TO BE SPLIT IN MULTIPLE COMPONENTS".
- Three sidebar items share the same "Archive" label — navigation is a guessing game.
- ~40% of user-visible strings are hardcoded English, bypassing the i18n system.
- Twitch view reuses Subscription components with wrong labels.
- Toasts auto-close in 2 seconds with no dismiss button — error messages vanish before they can be read.
- `fp-ts` is a heavy dependency used for exactly one thing (`Option<T>` in 2 files).

### 4.8 Observable Logger Contention

Only one client can meaningfully consume the log stream. `Observe()` reads from a single channel — multiple connected clients compete for log lines, each receiving approximately half.

### 4.9 Lock File Bug

`dbutil/migrate.go` `lockFileExists()` uses `os.IsExist(err)` on the result of `os.Stat()`. This always returns false. Seed data is re-inserted on every startup (silently fails on duplicate key).

---

## 5. Roadmap for Improvements

### Phase 0: Stop the Bleeding (Week 1)

These are fixes that prevent data loss or server crashes. Do first.

| Priority | Item | Effort |
|----------|------|--------|
| P0 | Replace `panic()` in `process.go` with error returns | 1 hour |
| P0 | Add `return` after decode errors in `rest/handlers.go` | 15 min |
| P0 | Add mutex to `livestream/Monitor.streams` map | 30 min |
| P0 | Validate `JWT_SECRET` at startup — refuse to start if empty/short | 30 min |
| P0 | Remove `ENV JWT_SECRET=secret` from Dockerfile | 5 min |
| P0 | Fix `DeleteFile` — validate path is within download root | 30 min |
| P0 | Fix `ListDownloaded` — validate `SubDir` against download root | 30 min |

### Phase 1: Security Hardening (Weeks 2-3)

| Priority | Item | Effort |
|----------|------|--------|
| P1 | Default `RequireAuth` to `true` | 1 hour (includes updating docs/config) |
| P1 | Whitelist safe yt-dlp flags; block `--exec`, `--config-location`, `--batch-file`, `--cookies-from-browser` | 2 hours |
| P1 | Restrict CORS to configured origins | 1 hour |
| P1 | Fix `SendFile`/`DownloadFile` path check (HasPrefix, not Contains) | 30 min |
| P1 | Validate `DownloadRequest.Path` against download root | 30 min |
| P1 | Add rate limiting to login and download endpoints | 2 hours |
| P1 | Add auth middleware to `/status` endpoint | 15 min |
| P1 | Remove token from query string; use cookie-based WebSocket auth | 4 hours |

### Phase 2: Stabilization (Weeks 3-5)

| Priority | Item | Effort |
|----------|------|--------|
| P2 | Add basic test suite: process lifecycle, RPC handlers, auth middleware | 2 days |
| P2 | Add CI test workflow (`go test ./...`) | 1 hour |
| P2 | Implement `StatusErrored` — actually track failed downloads | 2 hours |
| P2 | Fix config precedence (CLI flags should override YAML) | 2 hours |
| P2 | Fix `lockFileExists()` bug | 15 min |
| P2 | Delete dead code: balancer.go, pool.go, worker.go, stack.go | 30 min |
| P2 | Fix sidebar labeling (three items called "Archive") | 1 hour |
| P2 | Extend toast duration for errors; add dismiss button | 1 hour |

### Phase 3: Architecture Simplification (Weeks 6-10)

| Priority | Item | Effort |
|----------|------|--------|
| P3 | Unify RPC and REST into a single REST API surface | 1 week |
| P3 | Replace WebSocket polling with SSE server-push for download progress | 3 days |
| P3 | Remove the JSON-RPC layer entirely | 2 days |
| P3 | Extract `internal/` into focused packages (process, queue, types) | 2 days |
| P3 | Replace gob session files with SQLite for active download state | 2 days |
| P3 | Replace EventBus (abandoned dep) with channels or a maintained alternative | 1 day |
| P3 | Remove fp-ts dependency; replace with native Optional/nullable patterns | 1 day |

### Phase 4: Feature Completeness (Ongoing)

| Priority | Item | Effort |
|----------|------|--------|
| P4 | Complete i18n coverage (40% of strings are hardcoded English) | 2 days |
| P4 | Write actual documentation (README, API docs, configuration guide) | 2 days |
| P4 | Replace Swagger Petstore template with real OpenAPI spec | 1 day |
| P4 | Add frontend test suite (vitest + testing-library) | 3 days |
| P4 | Decompose DownloadDialog.tsx monolith | 1 day |
| P4 | Accessibility pass (skip links, ARIA live regions, keyboard nav) | 2 days |
| P4 | Add proper retry/error recovery for failed downloads | 2 days |

---

## Appendix A: Individual Analysis Reports

Detailed reports from each analysis track are available in this directory:

- `architecture.md` — Full component inventory, communication protocols, concurrency model
- `security.md` — Vulnerability audit with severity ratings
- `data-processing.md` — Data flow traces, process lifecycle, state machines, race conditions
- `usability.md` — UI component inventory, workflow analysis, accessibility, UX problems
- `quality.md` — Code organization, error handling, test coverage, naming, technical debt

---

*This analysis was produced by forensic code review only. No documentation, design documents, or maintainer input was available. Findings reflect the codebase at commit e0ebe9a.*
