# yt-dlp-web-ui Architecture Analysis

**Date:** 2026-03-17
**Analyst:** Forensic architecture review of inherited codebase
**Codebase version:** 3.2.6 (per `package.json` and hardcoded `CURRENT_RPC_VERSION`)
**Repository:** github.com/marcopiovanello/yt-dlp-web-ui/v3
**Original author:** marcopiovanello

---

## 1. System Overview

This is a self-hosted web application that provides a browser-based UI for the `yt-dlp` command-line video downloader. It is a single Go binary that embeds a React SPA frontend at compile time. The server orchestrates yt-dlp child processes, tracks their progress, and exposes that state to the browser via JSON-RPC over WebSocket and HTTP, plus a parallel REST API.

Core capabilities:
- Single video download with format selection and custom yt-dlp arguments
- Playlist detection and parallel download of entries
- Livestream monitoring (wait-for-live, then download)
- Twitch stream monitoring (poll Helix API, auto-download when live)
- Subscription/cron-based channel monitoring (fetch latest video on schedule)
- File browser for downloaded content (list, download, delete, video playback)
- Archive database of completed downloads (SQLite)
- Custom download templates (saved argument presets)
- Netscape cookies file management for authenticated sites
- yt-dlp binary self-update
- Log streaming (WebSocket or SSE)
- Authentication via JWT (username/password) or OpenID Connect
- i18n (15 languages)

The system targets Docker deployment on Alpine Linux with Python (for yt-dlp pip install) and ffmpeg. It also supports bare-metal and devcontainer workflows.

---

## 2. Component Inventory

### Backend (Go) Packages

| Package | Purpose | Key Dependencies |
|---|---|---|
| `main` | Entry point; CLI flag parsing; `go:embed` for frontend/swagger assets | `server`, `config`, `openid` |
| `server` | HTTP server setup, router wiring, lifecycle management, graceful shutdown | `chi`, all domain packages |
| `server/config` | Singleton config struct; YAML file loading; merges with CLI flags | `gopkg.in/yaml.v3` |
| `server/internal` | Core process model: `Process`, `MemoryDB`, `MessageQueue`, `LoadBalancer`, `Pool`, `Worker`, `Stack` | `EventBus`, `semaphore`, `uuid` |
| `server/internal/livestream` | Livestream monitor: spawns yt-dlp in `--wait-for-video --simulate` mode, detects go-live, then queues real download | `internal` (Process, MQ, MemDB) |
| `server/rpc` | JSON-RPC service registration, WebSocket and HTTP POST handlers, `rpcRequest` wrapper around `net/rpc/jsonrpc` | `net/rpc`, `gorilla/websocket` |
| `server/rest` | REST API v1 handlers: exec, running, cookies, templates, version | `internal`, `sql` |
| `server/archive` | Archive domain (DDD-style): domain interfaces, repository (SQLite), service, REST handler | `sql`, `chi` |
| `server/archiver` | Event-bus subscriber that auto-archives completed downloads when `AutoArchive` is enabled | `EventBus`, `archive` |
| `server/subscription` | Subscription domain (DDD-style): CRUD for URL+cron subscriptions, cron task runner | `robfig/cron`, `sql` |
| `server/subscription/task` | `CronTaskRunner`: schedules yt-dlp fetches on cron, checks archive.txt for duplicates, publishes to MQ | `cron`, `internal` |
| `server/status` | Aggregation endpoint: counts pending/downloading/completed processes, sums download speed | `internal` (MemoryDB) |
| `server/twitch` | Twitch Helix API client, OAuth2 client-credentials auth manager, stream monitor, REST handlers | `net/http` |
| `server/filebrowser` | File listing, deletion, download (octet-stream), video serving, bulk zip download | `os`, `archive/zip` |
| `server/formats` | Calls `yt-dlp -J` to parse available formats for a URL | `os/exec` |
| `server/logging` | `ObservableLogger` (channel-based writer), log rotation with gzip, WebSocket + SSE log streaming | `gorilla/websocket` |
| `server/middleware` | JWT validation (`X-Authentication` header or `?token=` query param), CORS, auth-by-config dispatcher | `golang-jwt/jwt` |
| `server/openid` | OpenID Connect via `go-oidc`: login redirect, callback (sign-in), cookie-based session, middleware | `go-oidc`, `oauth2` |
| `server/user` | Username/password login handler; issues JWT with 30-day expiry | `golang-jwt/jwt`, `config` |
| `server/updater` | Runs `yt-dlp -U` to self-update the binary | `os/exec` |
| `server/sys` | Unix filesystem operations: free space via `statfs`, directory tree via DFS | `unix`, `internal` (Stack) |
| `server/playlist` | Playlist metadata types; modifier functions (`--playlist-start`, `--playlist-end`, `--playlist-reverse`, `--max-downloads`) | `common` |
| `server/common` | Shared `DownloadInfo` struct (deserialized from `yt-dlp -J` output) | none |
| `server/dbutil` | SQLite schema migration (CREATE TABLE IF NOT EXISTS for templates, archive, subscriptions); seed data | `sql`, `config` |
| `server/cli` | ANSI color constants for terminal output | none |

### Frontend (TypeScript/React)

| Module | Purpose |
|---|---|
| `src/index.tsx` | React root mount |
| `src/App.tsx` | Jotai `Provider` + `RouterProvider` |
| `src/router.tsx` | Hash-based routing (`createHashRouter`); lazy-loaded views |
| `src/Layout.tsx` | MUI shell: AppBar, Drawer navigation, SocketSubscriber, Footer, Toaster |
| `src/lib/rpcClient.ts` | `RPCClient` class: WebSocket (rxjs `webSocket`) for polling, HTTP POST for commands |
| `src/lib/httpClient.ts` | `ffetch`: fp-ts TaskEither wrapper around `fetch` with JWT header injection |
| `src/lib/i18n.ts` | Singleton `Translator` class; loads YAML translation files via dynamic import |
| `src/atoms/*.ts` | Jotai atoms for all state: downloads, RPC client, settings, templates, status, UI, toasts |
| `src/hooks/*.ts` | Custom hooks: `useRPC`, `useI18n`, `useFetch`, `useSubscription`, `useObservable`, `useToast` |
| `src/components/SocketSubscriber.tsx` | Invisible component; subscribes to RPC WebSocket, polls `Service.Running`, updates download state |
| `src/views/*.tsx` | Page components: Home, Settings, Archive, Filebrowser, Subscriptions, Livestream, Twitch, Terminal, Login |
| `src/components/*.tsx` | UI components: DownloadDialog, DownloadCard, FormatsGrid, TemplatesEditor, etc. |
| `src/services/subscriptions.ts` | Subscription type definition (service class is commented out) |
| `src/types/index.ts` | TypeScript type definitions mirroring backend structs |
| `src/providers/ToasterProvider.tsx` | MUI Snackbar-based toast notification system |

---

## 3. Backend Architecture

### Entry Point and Initialization (`main.go`)

1. `init()` parses CLI flags (host, port, queue size, paths, auth credentials, logging options).
2. `main()` extracts embedded frontend from `go:embed`, creates the config singleton, populates it from flags, then calls `config.LoadFile()` to merge YAML on top.
3. Calls `openid.Configure()` if OpenID is enabled.
4. Calls `server.RunBlocking()`.

### Server Startup (`server/server.go` - `RunBlocking`)

1. Creates `MemoryDB` (in-memory process store).
2. Configures structured logging with `slog` (multi-writer: stdout, observable logger, optional file logger with daily rotation).
3. Opens SQLite database, runs migrations.
4. Creates `MessageQueue` with configured concurrency, sets up consumers.
5. Restores MemoryDB from `session.dat` (gob-encoded); re-publishes incomplete downloads to MQ.
6. Starts MemoryDB event listener (handles auto-remove of completed processes).
7. Creates `livestream.Monitor`, restores persisted state, starts scheduler.
8. Creates `twitch.Monitor` with auth manager, restores state, starts polling loop.
9. Calls `newServer()` to build the chi router.
10. Starts graceful shutdown handler (SIGINT, SIGTERM, SIGQUIT).
11. Starts auto-persist goroutine (every 5 minutes: MemoryDB, livestream state, twitch state).
12. Listens on TCP or Unix socket.

### Router and Middleware Chain (`newServer`)

Router: `go-chi/chi/v5`

Global middleware:
- CORS (allow all origins, all methods, all headers, credentials=true)

Route groups and their middleware:

| Route | Middleware | Handler |
|---|---|---|
| `/{baseUrl}/` | none | Static file server (embedded or external frontend) |
| `/openapi` | none | Static file server (embedded swagger) |
| `/filebrowser/*` | `ApplyAuthenticationByConfig` | File operations |
| `/archive/*` | Auth by config (JWT or OpenID) | Archive CRUD |
| `/auth/login` | none | JWT login |
| `/auth/logout` | none | JWT logout |
| `/auth/openid/*` | none | OpenID login/signin/logout |
| `/rpc/ws` | JWT or OpenID (if configured) | WebSocket JSON-RPC |
| `/rpc/http` | JWT or OpenID (if configured) | HTTP POST JSON-RPC |
| `/api/v1/*` | JWT or OpenID (if configured) | REST API |
| `/log/ws` | Auth by config | WebSocket log stream |
| `/log/sse` | Auth by config | SSE log stream |
| `/status/` | none | Status aggregation |
| `/subscriptions/*` | Auth by config | Subscription CRUD |
| `/twitch/*` | `ApplyAuthenticationByConfig` | Twitch user monitoring |

### Authentication

Two mutually independent auth systems:

**JWT Auth** (`--auth` flag or `require_auth: true`):
- Login: POST `/auth/login` with `{username, password}` -> returns JWT signed with `JWT_SECRET` env var (HMAC-SHA256), 30-day expiry.
- Validation: `X-Authentication` header or `?token=` query parameter. Custom expiry claim (`expiresAt` as RFC3339 string in claims, not standard `exp`).
- Logout: GET `/auth/logout` clears an httpOnly cookie named `jwt-yt-dlp-webui` (but login does not set this cookie -- inconsistency noted).

**OpenID Connect** (`use_openid: true` in config):
- Redirect-based flow with state + nonce cookies.
- ID token stored in `oid-token` httpOnly cookie.
- Middleware verifies the cookie token on each request.
- Optional email whitelist ACL.

Both can be enabled simultaneously; middleware is stacked (JWT first, then OpenID).

### RPC System

The JSON-RPC mechanism uses Go's standard `net/rpc` package with `net/rpc/jsonrpc` codec, but with a custom adapter (`rpcRequest` in `rpc/wrapper.go`).

The `rpcRequest` struct implements `io.ReadWriteCloser`:
- `Read()` reads from the incoming request body (HTTP POST body or WebSocket message).
- `Write()` writes to an internal `bytes.Buffer`.
- `Close()` signals completion on a `done` channel.
- `Call()` spawns `jsonrpc.ServeConn(r)` in a goroutine, blocks on `done`, returns the buffer.

This means each RPC call is a one-shot request-response, not a persistent codec connection. The WebSocket handler loops reading messages and processing them sequentially per connection.

Registered RPC methods (all on `Service` receiver):
- `Service.Exec` - Start a single download
- `Service.ExecPlaylist` - Detect and download playlist entries
- `Service.ExecLivestream` - Add URL to livestream monitor
- `Service.ProgressLivestream` - Get livestream monitor status
- `Service.KillLivestream` - Kill specific livestream
- `Service.KillAllLivestream` - Kill all livestreams
- `Service.Progess` - Get progress of specific download (note: typo in method name)
- `Service.Formats` - Get available formats for URL
- `Service.Pending` - Get list of pending process IDs
- `Service.Running` - Get all process details
- `Service.Kill` - Kill specific process
- `Service.KillAll` - Kill all processes
- `Service.Clear` - Remove process from memory
- `Service.ClearCompleted` - Remove all completed processes
- `Service.FreeSpace` - Get free disk space
- `Service.DirectoryTree` - Get directory listing
- `Service.UpdateExecutable` - Update yt-dlp binary

---

## 4. Frontend Architecture

### Technology Stack
- React 19 with TypeScript
- Vite 6 (build tool, with SWC for JSX transform)
- MUI 6 (Material UI component library)
- Jotai (atomic state management)
- rxjs (WebSocket observable, timer-based polling)
- fp-ts (functional programming: `Option`, `Either`, `TaskEither`, `pipe`)
- react-router-dom 6 (hash-based routing)
- react-virtuoso (virtualized lists)
- YAML-based i18n (15 languages, loaded via vite-plugin-yaml)

### State Management (Jotai Atoms)

All application state lives in Jotai atoms. No Redux, no Context API for state.

Key atom groups:
- **`atoms/rpc.ts`**: `rpcClientState` (derived atom creating `RPCClient` instance from server address/port settings), `rpcPollingTimeState` (configurable, default 1000ms).
- **`atoms/downloads.ts`**: `downloadsState` (fp-ts `Option<RPCResult[]>`), `activeDownloadsState` (unwrapped array), `loadingDownloadsState`.
- **`atoms/settings.ts`**: Extensive settings persisted to localStorage via `atomWithStorage`: server address, port, language, theme, accent, CLI args, format selection toggle, file renaming toggle, path overriding toggle, list/grid view toggle, reverse proxy configuration, app title. Derived atoms compute full server URL, RPC endpoints, WebSocket endpoints.
- **`atoms/status.ts`**: `connectedState`, `freeSpaceBytesState` (async), `availableDownloadPathsState` (async), `ytdlpRpcVersionState` (async).
- **`atoms/downloadTemplate.ts`**: `cookiesTemplateState`, `customArgsState`, `filenameTemplateState`, `savedTemplatesState`.
- **`atoms/toast.ts`**: Toast notification queue.
- **`atoms/ui.ts`**: `loadingAtom`, `totalDownloadSpeedState`.

### Communication with Backend

The frontend uses two parallel communication channels to the backend:

**1. WebSocket (rxjs `webSocket`)** - Used exclusively for polling `Service.Running`:
- `SocketSubscriber` component subscribes to the WebSocket observable.
- On connection, it starts a `timer(0, pollingTime)` that calls `client.running()` at the configured interval (default 1 second).
- `client.running()` sends a JSON-RPC request via WebSocket; the response (array of process states) is pushed into `downloadsState`.
- The WebSocket is also used for initial connection detection.

**2. HTTP POST to `/rpc/http`** - Used for all command operations:
- `client.download()`, `client.formats()`, `client.kill()`, `client.killAll()`, `client.clear()`, `client.freeSpace()`, `client.directoryTree()`, `client.execLivestream()`, `client.progressLivestream()`, `client.killLivestream()`, `client.killAllLivestream()`, `client.updateExecutable()`, `client.clearCompleted()`.

**3. REST API via `ffetch` / `useFetch`** - Used for non-RPC operations:
- Templates CRUD (`/api/v1/template/*`)
- Cookies management (`/api/v1/cookies`)
- Version info (`/api/v1/version`)
- Archive listing and management (`/archive/*`)
- Subscription CRUD (`/subscriptions/*`)
- File browser operations (`/filebrowser/*`)
- Twitch user management (`/twitch/*`)
- Log streaming (`/log/ws` or `/log/sse`)

The decision of which channel to use is hardcoded per operation in `RPCClient` -- not dynamically determined.

### View Hierarchy

```
App
  Provider (Jotai)
    RouterProvider (HashRouter)
      Layout
        SocketSubscriber (invisible, manages WebSocket)
        AppBar
        Drawer (navigation)
        Outlet ->
          Home (download cards, download dialog, speed dial)
          Settings (server config, UI toggles, template editor)
          Archive (paginated archive entries)
          Filebrowser (directory listing, play/download/delete)
          Subscriptions (CRUD with cron expressions)
          Livestream (livestream monitor status, add/kill)
          Twitch (monitored users list, add/remove)
          Terminal (log viewer via WebSocket)
          Login (username/password form)
          ErrorBoundary
        Footer
        Toaster
```

---

## 5. Data Layer

### SQLite Database (`local.db`)

Three tables, created via `dbutil.Migrate()`:

**`templates`**
```sql
CREATE TABLE IF NOT EXISTS templates (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    content TEXT NOT NULL
);
```
Seeded with two default templates on first run: "default" (`--no-mtime`) and "audio only" (`-x`). Seed is guarded by a `.db.lock` file (note: `lockFileExists()` has a bug -- uses `os.IsExist(err)` instead of `!os.IsNotExist(err)`, so the lock file check may not work correctly, causing seed data to be re-inserted on every startup).

**`archive`**
```sql
CREATE TABLE IF NOT EXISTS archive (
    id CHAR(36) PRIMARY KEY,
    title VARCHAR(255) NOT NULL,
    path VARCHAR(255) NOT NULL,
    thumbnail TEXT,
    source VARCHAR(255),
    metadata TEXT,
    created_at DATETIME
);
```
Populated automatically when `auto_archive: true` is configured and a download completes. Uses cursor-based pagination via SQLite `rowid`.

**`subscriptions`**
```sql
CREATE TABLE IF NOT EXISTS subscriptions (
    id CHAR(36) PRIMARY KEY,
    url VARCHAR(2048) UNIQUE NOT NULL,
    params TEXT NOT NULL,
    cron TEXT
);
```

All IDs are UUIDv4 strings. No foreign keys. No indexes beyond primary keys. SQLite driver is `modernc.org/sqlite` (pure Go, no CGO required).

### In-Memory Database (`MemoryDB`)

A `sync.RWMutex`-protected `map[string]*Process`. This is the authoritative store for all active download processes.

- Persisted to `session.dat` (gob-encoded) every 5 minutes and on shutdown.
- Restored on startup; incomplete downloads are re-published to the message queue.
- Processes auto-remove from the map via `memDbEvents` channel when `AutoRemove` is true (used by subscription task runner).

### Session Persistence Files

All stored in the configured `SessionFilePath` directory:
- `session.dat` -- gob-encoded `Session{Processes []ProcessResponse}`
- `livestreams.dat` -- gob-encoded `[]string` (URLs)
- `twitch-monitor.dat` -- gob-encoded `[]string` (usernames)
- `archive.txt` -- plain text file used by yt-dlp's `--download-archive` for deduplication in subscription tasks

### Data Flow

```
User request -> RPC/REST handler -> Process created -> MemoryDB.Set()
  -> MessageQueue.Publish() -> EventBus "process:pending"
  -> downloadConsumer (semaphore-bounded) -> Process.Start()
    -> exec.Command(yt-dlp ...) -> parse stdout progress -> update Process.Progress
    -> Process.Complete() -> optional auto-archive via archiver EventBus
  -> metadataSubscriber (concurrent, semaphore=1) -> Process.SetMetadata()
    -> exec.Command(yt-dlp -J) -> update Process.Info
```

---

## 6. Communication Protocols

### JSON-RPC 1.0 over WebSocket (`/rpc/ws`)

Protocol: Standard JSON-RPC 1.0 via Go's `net/rpc/jsonrpc`.

Request format:
```json
{"method": "Service.Running", "params": [], "id": "42"}
```

Response format:
```json
{"result": [...], "error": null, "id": "42"}
```

The WebSocket connection is persistent. The frontend opens one WebSocket and uses it exclusively for polling `Service.Running` on a configurable interval (default 1 second). Each poll sends a JSON-RPC request and receives a response with the full list of active processes.

On connection, the server sends `{"Status": "connected"}`.

### JSON-RPC 1.0 over HTTP POST (`/rpc/http`)

Same JSON-RPC protocol, but request-response over a single HTTP POST. Used for all command operations (exec, kill, formats, etc). Auth token passed via `X-Authentication` header.

### REST API (`/api/v1/*`)

Standard JSON REST endpoints. Used for template CRUD, cookie management, version info, and the `exec`/`running` endpoints (duplicating RPC functionality).

### Log Streaming

Two options, both on `/log/`:
- **WebSocket** (`/log/ws`): Server pushes JSON-encoded log strings.
- **SSE** (`/log/sse`): Server-Sent Events with `event: log` and `data:` fields.

Both consume from the same `ObservableLogger` channel (buffered at 100 entries, drops on overflow).

---

## 7. External Dependencies

### yt-dlp Binary

The core dependency. Invoked via `os/exec.Command` throughout the codebase. Configured path via `--driver` flag or `downloaderPath` in YAML (default: `yt-dlp` in PATH).

Used for:
- Downloading: `yt-dlp <url> --newline --no-colors --no-playlist --progress-template <template> -o <path>`
- Metadata: `yt-dlp <url> -J`
- Formats: `yt-dlp <url> -J` (same as metadata)
- Playlist detection: `yt-dlp <url> --flat-playlist -J`
- Filename resolution: `yt-dlp --print filename -o <template> <url>`
- Livestream monitoring: `yt-dlp <url> --wait-for-video 30 --no-colors --simulate --newline --paths <dir>`
- Subscription channel latest: `yt-dlp -I1 --flat-playlist --print webpage_url <url>`
- Archive check: `yt-dlp --print "%(extractor)s %(id)s" <url>`
- Self-update: `yt-dlp -U`
- Version check: `yt-dlp --version`

All processes spawned with `Setpgid: true` for process group management. Killed via `SIGTERM` to the process group.

### ffmpeg

Not directly invoked by the Go code. Required by yt-dlp for post-processing (merging formats, converting). Livestream downloads explicitly pass `--downloader ffmpeg --no-part`.

Installed in Docker image via `apk add ffmpeg`.

### Twitch Helix API

Client credentials OAuth2 flow against `https://id.twitch.tv/oauth2/token`. Polls `https://api.twitch.tv/helix/streams?user_login=<name>` on a configurable interval (default 5 minutes).

Configuration required in YAML:
```yaml
twitch:
  client_id: "..."
  client_secret: "..."
  check_interval: 5m  # optional, default 5m
```

When a monitored user goes live, the default handler creates a `Process` with `Livestream: true` and params `["--downloader", "ffmpeg", "--no-part"]`, publishes it to the message queue.

### OpenID Connect

Uses `coreos/go-oidc` and `golang.org/x/oauth2`. Requires:
```yaml
use_openid: true
openid_provider_url: "https://..."
openid_client_id: "..."
openid_client_secret: "..."
openid_redirect_url: "https://..."
openid_email_whitelist:  # optional
  - "user@example.com"
```

---

## 8. Configuration System

### Precedence (last wins)

1. Hardcoded defaults in `flag.Var()` calls
2. Environment variables: `USERNAME`, `PASSWORD` (only for auth credentials, read at flag default time)
3. CLI flags (parsed in `init()`)
4. YAML config file (merged on top via `yaml.Decode` into the same struct)

This means YAML values override CLI flags, which is the opposite of typical convention. The TODO comment in `main.go` acknowledges this: "find an alternative way to populate the config struct from flags or config file."

Additionally, `runtime.NumCPU() <= 2` forces `QueueSize = 1` after flags are set but before YAML is loaded, so YAML can override this restriction.

### CLI Flags

| Flag | Default | Description |
|---|---|---|
| `-host` | `0.0.0.0` | Listen address (prefix with `/` for Unix socket) |
| `-port` | `3033` | Listen port |
| `-qs` | `2` | Queue size (concurrent downloads) |
| `-conf` | `./config.yml` | Config file path |
| `-out` | `.` | Download output directory |
| `-driver` | `yt-dlp` | yt-dlp binary path |
| `-session` | `.` | Session file directory |
| `-db` | `local.db` | SQLite database path |
| `-web` | `""` | External frontend path (overrides embedded) |
| `-fl` | `false` | Enable file logging |
| `-lf` | `yt-dlp-webui.log` | Log file path |
| `-auth` | `false` | Enable JWT auth |
| `-user` | `$USERNAME` | Auth username |
| `-pass` | `$PASSWORD` | Auth password |

### YAML Config

All fields from the `Config` struct are YAML-decodable. See struct tags in `server/config/config.go`. Notable YAML-only fields not exposed as CLI flags:
- `base_url` -- URL prefix for reverse proxy deployments
- `use_openid`, `openid_*` -- OpenID Connect configuration
- `auto_archive` -- Auto-archive completed downloads to SQLite
- `twitch.*` -- Twitch API credentials and check interval
- `frontend_path` -- Alternative to `-web` flag

### Environment Variables

| Variable | Usage |
|---|---|
| `USERNAME` | Default value for `-user` flag |
| `PASSWORD` | Default value for `-pass` flag |
| `JWT_SECRET` | HMAC signing key for JWT tokens (read directly by middleware, not in config struct) |

---

## 9. Build System

### Frontend Build

- Vite 6 with `@vitejs/plugin-react-swc` and `@modyfi/vite-plugin-yaml`
- Package manager: pnpm
- Output: `frontend/dist/`
- `pnpm build` produces `index.html` + `assets/*`

### Go Build

- `go:embed` directives in `main.go` embed `frontend/dist/index.html`, `frontend/dist/assets/*`, and `openapi/*` into the binary.
- `CGO_ENABLED=0` for static linking (pure Go SQLite driver).
- `make all` builds frontend then Go binary.
- `make multiarch` cross-compiles for linux/amd64, linux/arm64, linux/armv6, linux/armv7.

### Docker Multi-Stage Build

Three stages:

1. **`ui` (node:22-slim)**: Install pnpm, build frontend.
2. **`build` (golang)**: Copy source + built frontend, compile Go binary.
3. **Runtime (python:3.13.2-alpine3.21)**: Install ffmpeg, ca-certificates, curl, wget, gnutls, yt-dlp (via pip with extras). Copy binary. Expose 3033. Volumes: `/downloads`, `/config`.

Entrypoint: `./yt-dlp-webui --out /downloads --conf /config/config.yml --db /config/local.db`

Sets `JWT_SECRET=secret` as default (insecure; should be overridden in production).

### Devcontainer

Uses `mcr.microsoft.com/devcontainers/go:1-1.23-bookworm` with pnpm, ffmpeg, and yt-dlp features. Post-create builds the full project.

---

## 10. Concurrency Model

### Message Queue (`server/internal/message_queue.go`)

Built on `asaskevich/EventBus`. Two async subscribers on the `"process:pending"` topic:

1. **`downloadConsumer`**: Bounded by a weighted semaphore (weight = `QueueSize`, default 2). Acquires 1 before starting a download, releases on completion. Livestream downloads bypass the semaphore (`go p.Start()`). This is the primary concurrency control mechanism.

2. **`metadataSubscriber`**: Bounded by semaphore of weight 1. Fetches metadata (`yt-dlp -J`) for each queued process. Runs concurrently with downloads.

Both subscribers use `SubscribeAsync` with `transactional=false`, meaning they do not block each other.

### Process Lifecycle

Each `Process.Start()` is a blocking call that:
1. Spawns `yt-dlp` as a child process with `Setpgid: true`.
2. Reads stdout line-by-line via goroutine (`produceLogs` -> channel -> `consumeLogs`).
3. Reads stderr via goroutine for error detection.
4. Blocks on `cmd.Wait()`.
5. On completion, calls `Process.Complete()` which triggers auto-archive and signals the MemoryDB event listener.

### Load Balancer (Unused)

`server/internal/balancer.go` implements a heap-based load balancer with a pool of workers. This code exists but is **not used** by the current system -- the `MessageQueue` with semaphore-based concurrency is used instead. This appears to be dead code from an earlier design.

### Goroutines Spawned at Startup

1. `mq.downloadConsumer()` -- event bus subscriber
2. `mq.metadataSubscriber()` -- event bus subscriber
3. `mdb.Restore(mq)` -- one-shot restore
4. `mdb.EventListener()` -- long-lived, processes auto-remove events
5. `lm.Schedule()` -- long-lived, processes livestream completion signals
6. `lm.Restore()` -- one-shot restore
7. `tm.Monitor()` -- long-lived, Twitch polling loop
8. `tm.Restore()` -- one-shot restore
9. `cronTaskRunner.Spawner()` -- long-lived, processes subscription tasks
10. `gracefulShutdown()` -- signal handler
11. `autoPersist()` -- periodic persistence (every 5 minutes)
12. Log rotation goroutine (if file logging enabled, rotates every 24 hours)
13. Per-download: `Process.Start()` is called by the EventBus subscriber, which spawns goroutines for stdout/stderr reading.
14. Per-livestream: `LiveStream.Start()` runs in its own goroutine.
15. Per-Twitch-poll: each user poll runs in its own goroutine.

### Persistence Safety

The `MemoryDB` uses `sync.RWMutex` for thread safety. However, the `Process` struct fields (`Progress`, `Info`, `Output`) are mutated without locking by the goroutines reading yt-dlp stdout. These mutations are read by the RPC `Running` handler. This is a data race by strict Go standards, though the practical impact is limited to potentially reading partially-updated progress values.

The livestream `Monitor.streams` map is not protected by a mutex. Adding and removing entries happens from different goroutines (`Add` from HTTP handler, `Schedule` from the done channel listener). This is a potential race condition.

The Twitch `Monitor` does use `sync.RWMutex` for its `monitored` map.

---

## Appendix: Notable Issues and Technical Debt

1. **Lock file bug in `dbutil/migrate.go`**: `lockFileExists()` uses `os.IsExist(err)` which checks if the error is "file already exists" (from creation), not "file does exist" (from stat). Should be `!os.IsNotExist(err)` or `err == nil`. This means seed data may be re-inserted on every startup.

2. **Dead code**: `LoadBalancer`, `Pool`, `Worker` in `server/internal/` are not used. `SubscriptionService` in the frontend is entirely commented out.

3. **Data races**: `Process` field mutations from stdout parsing goroutines are not synchronized. `livestream.Monitor.streams` lacks mutex protection.

4. **Config precedence inversion**: YAML config overrides CLI flags, which is unconventional. The author acknowledged this with a TODO.

5. **JWT inconsistency**: Login handler returns JWT in response body. Logout handler clears an httpOnly cookie. The JWT middleware checks `X-Authentication` header or query param, never cookies.

6. **Hardcoded RPC version**: `CURRENT_RPC_VERSION = "3.2.6"` in `rest/service.go`. No automated version management.

7. **Panic on yt-dlp failure**: `Process.Start()` calls `panic()` if it cannot get stdout/stderr pipes or start the process. This will crash the server.

8. **Archiver auto-archive condition**: The `Complete()` method checks `p.Progress.Percentage == "" && p.Progress.Speed == 0` to decide whether to archive. This is fragile -- it essentially checks if any progress was reported, not whether the download succeeded.

9. **Subscription task `Recoverer()`**: Method exists in the interface but panics with "unimplemented".

10. **Status service**: Created with `nil` for `utilityService` parameter (noted with `TODO: nil, wtf?`).

11. **CORS**: Allows all origins with credentials. This is a security concern if the service is exposed to the internet.

12. **JWT_SECRET**: Defaults to `"secret"` in the Dockerfile. No validation or warning if unchanged.

13. **File path traversal**: The file browser's `SendFile` and `DownloadFile` handlers check that the decoded path contains the download root path, but use `strings.Contains` on `filepath.Dir()` which could potentially be bypassed with crafted paths.

14. **Process group kills**: Uses `syscall.Kill(-pgid, SIGTERM)` which is Linux-specific. The `sys/fs.go` package also uses `unix.Statfs` directly. The application is Linux-only.
