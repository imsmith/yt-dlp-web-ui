# yt-dlp-web-ui: Data Flow & Process Lifecycle Analysis

Forensic analysis of the codebase at commit `e0ebe9a`. All paths relative to `server/`.

---

## 1. Download Lifecycle

### Entry Points

Downloads enter the system through three interfaces, all converging on the same internal path:

1. **JSON-RPC over WebSocket/HTTP** (`rpc/service.go` `Service.Exec`)
2. **REST API** (`rest/handlers.go` `Handler.Exec()` -> `rest/service.go` `Service.Exec`)
3. **Internal triggers** (subscription cron runner, Twitch monitor, livestream monitor completion)

### Single Download Flow

```
Client -> RPC Service.Exec(DownloadRequest)
  |
  v
MemoryDB.Set(process) -- assigns UUIDv4, stores *Process in map[string]*Process
  |
  v
MessageQueue.Publish(process) -- calls p.SetPending(), publishes to EventBus "process:pending"
  |
  v
[Two async subscribers fire concurrently on same EventBus topic]
  |
  +---> downloadConsumer: acquires semaphore (bounded by QueueSize), calls p.Start()
  |       - Livestream processes bypass semaphore via `go p.Start()` (unbounded concurrency)
  |       - Non-livestream blocks on semaphore then calls p.Start() synchronously
  |
  +---> metadataSubscriber: acquires separate semaphore (weight=1), calls p.SetMetadata()
          - Spawns `yt-dlp <url> -J` to fetch JSON metadata
          - Populates p.Info (title, thumbnail, resolution, etc.)
          - Runs concurrently with the download -- RACE CONDITION: metadata may arrive
            after download starts or even completes
```

### Process.Start() — The Download Itself (`internal/process.go`)

```
Process.Start():
  1. Sanitize params: remove entries matching `(\$\{)|(\&\&)` and empty strings
  2. Build output path: default "%(title)s.%(ext)s" in configured DownloadPath
  3. Build yt-dlp command with:
     - URL (stripped of ?list= suffix)
     - --newline, --no-colors, --no-playlist
     - --progress-template (custom JSON for download progress)
     - --progress-template (custom JSON for postprocess filepath)
     - --no-exec
     - User params appended
     - -o <path>/<filename> (unless user provided -P/--paths)
  4. cmd.SysProcAttr = Setpgid: true (new process group for clean kill)
  5. cmd.Start() -- spawns yt-dlp subprocess
  6. Store cmd.Process in p.proc
  7. Launch goroutines:
     - produceLogs: scanner on stdout -> channel
     - consumeLogs: reads channel, calls parseLogEntry
     - detectYtDlpErrors: scanner on stderr, logs errors
  8. cmd.Wait() -- blocks until yt-dlp exits
  9. Deferred: stdout.Close(), p.Complete(), cancel context
```

### Progress Parsing (`internal/process.go` parseLogEntry)

yt-dlp stdout is parsed line-by-line. Each line is attempted as two JSON templates:

- **ProgressTemplate**: `{"eta":N, "percentage":"X%", "speed":N}` -> updates `p.Progress`
- **PostprocessTemplate**: `{"filepath":"..."}` -> updates `p.Output.SavedFilePath`

Lines that don't parse as either are silently dropped.

### Completion (`internal/process.go` Complete)

```
Process.Complete():
  1. Auto-archive check: if p.Progress.Percentage == "" && p.Progress.Speed == 0
     -> publishes to archiver EventBus (if config.AutoArchive enabled)
     NOTE: This condition is unreliable. The author acknowledges: "it's not that deterministic :/"
     A download that never reported progress (fast download, error) will trigger archiving.
  2. Sets progress to StatusCompleted, percentage="-1", speed=0
  3. If SavedFilePath still empty, spawns ANOTHER yt-dlp process to resolve filename
  4. Sends p to memDbEvents channel
```

### memDbEvents Channel -> EventListener (`internal/memory_db.go`)

```
EventListener (goroutine, runs for lifetime of server):
  for p := range memDbEvents:
    if p.AutoRemove:
      mdb.Delete(p.Id)  // removes from in-memory table
```

`AutoRemove` is only set `true` for subscription-triggered downloads. Normal downloads remain in MemoryDB until explicitly cleared by the user.

### State Machine

```
StatusPending (0) -> StatusDownloading (1) -> StatusCompleted (2)
                                           -> StatusErrored (3) [DEFINED but NEVER SET]
```

**Critical finding**: `StatusErrored` is defined as constant `3` but is **never assigned anywhere in the codebase**. Failed downloads still transition to `StatusCompleted` because `Complete()` is called in the deferred block of `Start()` regardless of exit code. There is no error state.

---

## 2. Process Management

### Subprocess Spawning (`internal/process.go`)

- All yt-dlp subprocesses are spawned with `Setpgid: true` to create a new process group.
- The `*os.Process` handle is stored in `p.proc` after `cmd.Start()`.

### Kill Mechanism

```
Process.Kill():
  1. Gets process group ID via syscall.Getpgid(p.proc.Pid)
  2. Sends SIGTERM to entire process group via syscall.Kill(-pgid, SIGTERM)
  3. Deferred: sets p.Progress.Status = StatusCompleted
```

**Issue**: Kill sets status to `StatusCompleted` in a deferred block, but `Complete()` also sets status. If Kill races with the deferred Complete in Start(), both may fire. The Kill method does not cancel the context that controls `consumeLogs`, so the log consumer goroutine may keep running on a dead process until the context is cancelled by the deferred cancel in Start().

### Panics

`Process.Start()` calls `panic()` on three error conditions:
- Failed to get stdout pipe
- Failed to get stderr pipe
- Failed to start yt-dlp process

These panics will crash the goroutine (and potentially the entire server if not recovered by the EventBus library).

### Worker/Pool/Balancer (DEAD CODE)

`internal/worker.go`, `internal/pool.go`, `internal/balancer.go` implement a heap-based load balancer with worker pool. **This code is never instantiated or called anywhere.** The actual concurrency control is done via the semaphore in `MessageQueue.downloadConsumer`. These files are vestigial from an earlier architecture.

### Stack (`internal/stack.go`)

Generic stack implementation. Used only by `sys/fs.go` for DFS directory tree traversal. Not part of the download pipeline.

---

## 3. Queue System (`internal/message_queue.go`)

### Architecture

Uses `github.com/asaskevich/EventBus` -- an in-process pub/sub library. Not a durable queue.

```
MessageQueue:
  concurrency: int (from config QueueSize, default 2, capped to 1 if CPU <= 2)
  eventBus: evbus.Bus (in-memory pub/sub)
```

### Topic: "process:pending"

Two subscribers on the same topic, both registered with `SubscribeAsync`:

1. **downloadConsumer**: Semaphore-gated (weight = QueueSize). Calls `p.Start()` which blocks for the duration of the download. Livestream downloads bypass the semaphore via `go p.Start()`.

2. **metadataSubscriber**: Separate semaphore (weight = 1). Calls `p.SetMetadata()`. Runs concurrently with the download.

### Concurrency Semantics

- The EventBus `SubscribeAsync` with `transactional=false` means both subscribers receive every message, but neither blocks the other.
- The download semaphore limits concurrent yt-dlp download processes to `QueueSize`.
- Metadata fetching is serialized (semaphore weight 1) but runs independently.
- **Livestream downloads bypass the semaphore entirely** -- if a livestream comes through, it spawns `go p.Start()` which does not hold the semaphore. This means livestreams can exceed the configured concurrency limit.

### No Durability

Messages are lost on crash. The only recovery mechanism is session file restore on startup.

---

## 4. Playlist Handling (`internal/playlist.go`)

### Detection Flow

```
PlaylistDetect(req, mq, db):
  1. Spawn yt-dlp with --flat-playlist -J to get playlist metadata as JSON
  2. Decode into playlist.Metadata struct
  3. If m.Type == "" -> error "probably not a valid URL"
  4. If m.IsPlaylist() (type == "playlist"):
     a. Deduplicate entries by URL using slices.CompactFunc
     b. Remove entries containing "list=" in URL
     c. Apply modifiers (--playlist-start, --playlist-end, --max-downloads, --playlist-reverse)
     d. For each entry:
        - Replace %(playlist_title)s in rename template
        - Stagger CreatedAt by 10ms increments (author comment: "it's idiotic but it works")
        - Create Process, db.Set(), mq.Publish()
  5. If NOT a playlist (single video detected via -J):
     - Create single Process, db.Set(), mq.Publish()
     - BUG: calls cmd.Wait() again AFTER cmd already waited in step 1-3. This second
       Wait() will return immediately but is dead code.
```

### Playlist Modifiers (`playlist/modifiers.go`)

Applies yt-dlp playlist arguments client-side (on the fetched entry list), not via yt-dlp flags:
- `--playlist-start N`: slice entries from index N
- `--playlist-end N`: slice entries to index N
- `--max-downloads N`: take first N entries
- `--playlist-reverse`: reverse the slice

**Bug in guard()**: `func guard(i, len int) bool { return i+1 < len-1 }` -- the `len` parameter receives `len(modifier)` (the string length of the flag name, e.g., 16 for "--playlist-start"), NOT the length of the args slice. This guard will almost always return true and provides no meaningful bounds checking. If the flag is the last arg with no value following it, `args[i+1]` will panic with index out of range.

---

## 5. Livestream System (`internal/livestream/`)

### Monitor (`livestream/monitor.go`)

```
Monitor:
  streams: map[string]*LiveStream  (keyed by URL)
  done: chan *LiveStream
  mq, db references
```

**Schedule()**: Runs forever, reads from `done` channel, deletes completed livestreams from map.

**Add(url)**: Creates new LiveStream, calls `go ls.Start()`, stores in map. No mutex protection -- **race condition** on concurrent Add/Remove/Status calls to the `streams` map.

### LiveStream Lifecycle (`livestream/livestream.go`)

```
LiveStream.Start():
  1. Spawn yt-dlp with --wait-for-video 30 --simulate --newline
     (simulates download, waits for stream to go live, rechecks every 30s)
  2. Store process handle
  3. Launch goroutine: monitorStartTime(stdout)
     - Custom scanner splits on \r (yt-dlp uses carriage return for progress)
     - Parses "Remaining time until next attempt: HH:MM:SS" lines
     - Sets l.waitTime and l.liveDate
  4. cmd.Wait() -- blocks until yt-dlp simulate finishes (stream went live and ended, or error)
  5. Signal completion on done channel
  6. Create Process with Livestream=true and params [--downloader ffmpeg --no-part]
  7. db.Set() and mq.Publish() -- sends actual download to queue
```

**Kill semantics issue**: `Kill()` sends to `l.done` channel BEFORE killing the process. If the `done` channel is unbuffered and `Schedule()` is blocked elsewhere, this will deadlock.

### Persistence

Persists only URLs as `[]string` to `livestreams.dat` via gob encoding. On restore, re-adds all URLs (re-starts monitoring from scratch).

---

## 6. Format Detection (`formats/`)

### ParseURL (`formats/parser.go`)

```
ParseURL(url):
  1. Run yt-dlp <url> -J, capture full stdout
  2. Unmarshal SAME stdout into both Metadata and Format structs concurrently (WaitGroup)
  3. Set info.Best = *best
  4. Return Metadata (contains .Formats array and .Best)
```

**Bug**: `decodingError` is a shared variable written by two goroutines without synchronization. Last writer wins. If one decode succeeds and the other fails, the error may be incorrectly nil or incorrectly set.

**Bug**: On line 51, `return nil, err` uses the original `err` from `cmd.Output()` instead of `decodingError`. This means a JSON decode failure returns nil error if the command succeeded.

### Integration with RPC

`Service.Formats()` calls `ParseURL`, and if the result is a playlist, fires `go internal.PlaylistDetect()` as a side effect -- the format check silently starts downloading a playlist.

---

## 7. Archive System

### Two Separate Mechanisms

**1. Auto-Archive via EventBus (`archiver/archiver.go`)**

- Separate EventBus instance (not the MessageQueue's bus)
- Topic: "process:archive"
- Subscriber registered in `init()`: calls `archiveService.Archive()`
- `archiver.Publish()` is called from `Process.Complete()` only if `config.AutoArchive` is true
- **Init order dependency**: `archiver.Register(db)` must be called before any download completes, otherwise `archiveService` is nil and the subscriber will panic.

**2. REST Archive API (`archive/`)**

Clean layered architecture: REST handler -> Service -> Repository -> SQLite.

### Database Schema (from `dbutil/migrate.go`)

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

### Operations

- **Archive**: INSERT with new UUID (ignores the ID from the Process)
- **SoftDelete**: SELECT + DELETE in transaction (removes DB row, keeps file)
- **HardDelete**: SoftDelete + `os.Remove(entry.Path)` (removes both)
- **List**: Cursor-based pagination using `rowid`

### archive.txt (`archive/utils.go`)

Separate from SQLite. A flat text file (`archive.txt` in config dir) used by the subscription system. Contains `extractor_key video_id` pairs (yt-dlp's native archive format). Searched linearly to check if a download already exists.

---

## 8. Subscription System (`subscription/`)

### Database Schema

```sql
CREATE TABLE IF NOT EXISTS subscriptions (
    id CHAR(36) PRIMARY KEY,
    url VARCHAR(2048) UNIQUE NOT NULL,
    params TEXT NOT NULL,
    cron TEXT
);
```

### Lifecycle

```
Service.New():
  - Loads ALL subscriptions from DB
  - Submits each to CronTaskRunner

CronTaskRunner.Submit(subscription):
  - Parses cron expression
  - Sends monitorTask to tasks channel

CronTaskRunner.Spawner(ctx) [goroutine]:
  - Reads from tasks channel
  - For each task: stores in running map, starts doFetch goroutine

doFetch (generator goroutine):
  - Infinite loop: call fetcher(), signal completion, sleep until next schedule

fetcher():
  1. Run yt-dlp -I1 --flat-playlist --print webpage_url <channel_url>
     -> Gets URL of latest video
  2. Check archive.DownloadExists() against archive.txt
  3. If not exists: create Process with AutoRemove=true, --break-on-existing,
     --download-archive flags, db.Set(), mq.Publish()
  4. Return time until next cron schedule
```

**Issue**: `CronTaskRunner.Recoverer()` is defined in the interface but calls `panic("unimplemented")`.

**Issue**: The `errors` channel in CronTaskRunner is written to but never read. If `fetcher()` errors and the channel buffer fills (unbuffered), the goroutine will block forever.

**Issue**: `UpdateByExample` in the repository uses `WHERE id = ? OR url = ?` -- updating by URL match can affect unintended rows if URLs overlap.

**Issue**: When a subscription is updated via `UpdateByExample`, the running cron task is NOT restarted with the new schedule. The old schedule continues running.

---

## 9. Persistence

### In-Memory State (MemoryDB)

`map[string]*Process` protected by `sync.RWMutex`.

### Session File (`session.dat`)

- **Format**: Go `gob` encoding of `Session{Processes []ProcessResponse}`
- **Location**: `<SessionFilePath>/session.dat`
- **Write**: `MemoryDB.Persist()` serializes ALL processes (including completed)
- **Read**: `MemoryDB.Restore(mq)` on startup. Non-completed processes are re-published to the message queue.

### autoPersist Timer (`server.go`)

```go
go autoPersist(time.Minute*5, mdb, lm, tm)
```

Every 5 minutes, persists:
1. `mdb.Persist()` -> session.dat
2. `lm.Persist()` -> livestreams.dat
3. `tm.Persist()` -> twitch-monitor.dat

### Graceful Shutdown

On SIGTERM/SIGINT/SIGQUIT:
1. Persist MemoryDB
2. Persist livestream monitor
3. Persist Twitch monitor
4. Shutdown HTTP server

**Issue**: No persistence of the subscription cron runner state -- subscriptions survive via SQLite, but the running task schedule is rebuilt on restart.

### What Is NOT Persisted

- Active yt-dlp subprocess PIDs (orphaned on crash)
- Download progress mid-stream
- The EventBus message queue
- Livestream monitor wait times / live dates
- Twitch `lastState` map (whether a stream was previously live)

### SQLite (local.db)

Tables: `templates`, `archive`, `subscriptions`. Managed via `dbutil/migrate.go`.

**Lock file issue**: `lockFileExists()` uses `os.IsExist(err)` on the result of `os.Stat()`. This is incorrect -- `os.Stat` returns nil error if the file exists, and a non-nil error if it doesn't. `os.IsExist()` checks if an error indicates "file already exists" (e.g., from Create with O_EXCL), not "file was found". This function will always return `false`, meaning default templates are re-inserted on every startup (silently failing on duplicate key).

---

## 10. Twitch Integration (`twitch/`)

### Monitor Loop (`twitch/monitor.go`)

```
Monitor.Monitor(ctx, interval, handler):
  ticker := time.NewTicker(interval)  // default 5 minutes from config
  loop:
    case <-ticker.C:
      For each monitored user:
        go client.PollStream(user, liveChannel)
    case stream := <-liveChannel:
      if stream.IsLive && !wasLive (state transition detection):
        handler("https://www.twitch.tv/<username>")
      update lastState[username] = stream.IsLive
    case <-ctx.Done():
      return
```

### Authentication (`twitch/auth.go`)

OAuth2 client credentials flow against `https://id.twitch.tv/oauth2/token`.
- Caches token with expiry
- Returns cached token if still valid
- **No mutex on token refresh** -- concurrent PollStream goroutines could trigger multiple simultaneous token refreshes, which is wasteful but not incorrect since the token is a value copy in each Client.

Actually, `NewTwitchClient` copies the AuthenticationManager by value (`authenticationManager: *am`), so each Client has its own copy. Token caching is per-client, not shared. Multiple clients will each independently fetch tokens.

### Download Handler

```go
DEFAULT_DOWNLOAD_HANDLER(db, mq) -> func(url string) error:
  Create Process with Livestream=true, params [--downloader ffmpeg --no-part]
  db.Set(p), mq.Publish(p)
```

Since `Livestream=true`, these downloads bypass the semaphore in downloadConsumer.

### Persistence

Persists monitored usernames to `twitch-monitor.dat` via gob. On restore, recreates Client objects for each user. `lastState` is NOT persisted, so after restart all streams are considered "not live" and the next live detection will re-trigger downloads.

---

## 11. File Browser (`filebrowser/handlers.go`)

### Endpoints

- **POST /filebrowser/downloaded**: Lists files in download directory. Accepts `subdir` and `orderBy` params. Filters out dotfiles, `.part`, `.ytdl` files. Can sort by modtime.
- **POST /filebrowser/delete**: Deletes a file by path. **Path traversal risk**: accepts arbitrary `path` from request body, calls `os.Remove()` directly with no validation against download root.
- **GET /filebrowser/d/{id}**: Download file. Path is base64-encoded in URL param. Validates that the decoded path is within the download root directory.
- **GET /filebrowser/v/{id}**: Serve/stream file. Same base64 + path validation as download.
- **GET /filebrowser/bulk**: Zip all completed downloads from MemoryDB and stream as response.

### Security Note

`DeleteFile` does NOT validate that the path is within the download directory. Unlike `SendFile` and `DownloadFile` which check `filepath.Dir(filepath.Clean(filename))` contains `filepath.Clean(root)`, the delete handler accepts any path. This is a **path traversal vulnerability** -- an authenticated user can delete arbitrary files on the filesystem.

The video regex `(?i)/\.mov|\.mp4|\.webm|\.mvk|/gmi` has broken syntax -- the forward slashes and flags are embedded in the pattern literally, not as regex delimiters. This regex will match strings containing `/` followed by `.mov`, or `.mp4`, or `.webm`, or `.mvk`, or `/gmi` anywhere. It does not correctly match video file extensions.

---

## 12. Status / Logging

### Status System (`status/`)

**GET /status/**: Returns JSON with counts of downloading, pending, completed processes and aggregate download speed. All derived from MemoryDB.All() with filtering.

The status service constructor receives `nil` for `utilityService` (acknowledged with `//TODO: nil, wtf?`). Version info code is commented out in the service.

### Observable Logger (`logging/observable_logger.go`)

```
ObservableLogger:
  logsChan: chan []byte (buffered, capacity 100)
  Write(p []byte): non-blocking send to channel (drops if full)
  Observe(ctx): returns channel that mirrors logsChan, cancellable via context
```

Registered as one of the `io.MultiWriter` targets for `slog`. Every log line written by slog goes to:
1. os.Stdout
2. ObservableLogger (for web clients)
3. Optional file logger (with rotation)

### Log Delivery

- **WebSocket** (`/log/ws`): Upgrades to WS, sends each log line as JSON
- **SSE** (`/log/sse`): Server-Sent Events stream, sends log lines as `event: log`

**Issue**: Only one subscriber can meaningfully consume the ObservableLogger at a time. `Observe()` reads from `logsChan` which is a single channel. If two clients connect, they compete for log lines -- each client gets approximately half the logs, not all of them.

### File Logger (`logging/file_logger.go`)

Rotates every 24 hours (goroutine in `server.go`). Old logs are gzip-compressed. Naming: `<filename>-<RFC3339>.log.gz`.

**Bug in Rotate()**: Calls `zw.Close()` before `zw.Flush()` in the deferred block. Close already flushes, but the order is reversed from correct cleanup. Also, the mutex is unlocked inside the function body rather than via defer, which is fragile.

---

## Summary of Architectural Issues

### Race Conditions
1. **MemoryDB vs Process mutation**: Process fields (Progress, Info, Output) are mutated by goroutines (consumeLogs, metadataSubscriber, Complete) without synchronization. The MemoryDB mutex only protects the map operations, not the Process struct fields.
2. **Livestream Monitor.streams map**: No mutex; Add/Remove/Status can race.
3. **formats.ParseURL decodingError**: Shared variable written by concurrent goroutines.
4. **Twitch Monitor.lastState**: Written in Monitor() goroutine, read would race with any concurrent access (though currently single-consumer).

### Error Handling Gaps
1. `StatusErrored` is defined but never assigned. All downloads complete as "completed."
2. `Process.Start()` panics on pipe/start failures instead of returning errors.
3. Subscription `errors` channel is never consumed; will deadlock on error.
4. `CronTaskRunner.Recoverer()` panics with "unimplemented."

### Security
1. **Path traversal in DeleteFile**: No validation of delete path against download root.
2. **CORS**: AllowOriginFunc returns true for all origins with credentials enabled.

### Dead Code
1. `internal/worker.go`, `internal/pool.go`, `internal/balancer.go` -- heap-based load balancer, never used.

### Data Loss Vectors
1. In-memory EventBus: messages lost on crash.
2. Session persistence is periodic (5min) + shutdown hook. Crash between persists loses state.
3. Twitch `lastState` not persisted; restart may re-trigger downloads for already-captured streams.
4. `lockFileExists()` always returns false due to incorrect `os.IsExist` usage.
