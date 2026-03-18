# Task Registry

## Summary
- Total: 24
<<<<<<< HEAD
- Complete: 0
- In Progress: 0
- Pending: 24
=======
- Complete: 24
- In Progress: 0
- Pending: 0
>>>>>>> origin/integration
- Uncompletable: 0

## Phase 0: Stop the Bleeding

### TASK-001
- **Description:** Replace panics in process.go with error returns. Lines 122, 128, 133 call panic() on stdout/stderr pipe errors and cmd.Start failure. Return errors instead so the server doesn't crash on transient OS errors.
- **Phase:** 0
- **Files:** server/internal/process.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-1
>>>>>>> origin/integration
- **Failure Log:**

### TASK-002
- **Description:** Add missing return statements after JSON decode errors in rest/handlers.go. Lines ~28 and ~53: after json.NewDecoder().Decode() fails, execution continues with zero-value DownloadRequest. Add return after each error response.
- **Phase:** 0
- **Files:** server/rest/handlers.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-2
>>>>>>> origin/integration
- **Failure Log:**

### TASK-003
- **Description:** Add sync.RWMutex to livestream Monitor.streams map. The map is accessed from Add(), Remove(), Status(), and Schedule() across goroutines with no synchronization. Add a mutex and use it consistently.
- **Phase:** 0
- **Files:** server/internal/livestream/monitor.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-3
>>>>>>> origin/integration
- **Failure Log:**

### TASK-004
- **Description:** Validate JWT_SECRET at startup. In server.go RunBlocking(), after config is loaded, check that os.Getenv("JWT_SECRET") is non-empty and at least 32 bytes. Log a CRITICAL warning and refuse to enable auth if the secret is weak. Do not panic — run without auth and log the reason.
- **Phase:** 0
- **Files:** server/server.go, server/middleware/jwt.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-4
>>>>>>> origin/integration
- **Failure Log:**

### TASK-005
- **Description:** Remove ENV JWT_SECRET=secret from Dockerfile. This hardcoded default defeats authentication. Remove the line entirely.
- **Phase:** 0
- **Files:** Dockerfile
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-5
>>>>>>> origin/integration
- **Failure Log:**

### TASK-006
- **Description:** Fix DeleteFile path traversal. In filebrowser/handlers.go DeleteFile(), validate that the resolved path (filepath.Clean) is within the configured download root directory using strings.HasPrefix before calling os.Remove.
- **Phase:** 0
- **Files:** server/filebrowser/handlers.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-6
>>>>>>> origin/integration
- **Failure Log:**

### TASK-007
- **Description:** Fix ListDownloaded path traversal. In filebrowser/handlers.go ListDownloaded(), validate that filepath.Join(root, req.SubDir) after filepath.Clean is still within root using strings.HasPrefix.
- **Phase:** 0
- **Files:** server/filebrowser/handlers.go
- **Dependencies:** TASK-006
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-11
>>>>>>> origin/integration
- **Failure Log:**

## Phase 1: Security Hardening

### TASK-008
- **Description:** Default RequireAuth to true. In main.go, change the flag default from false to true. Update the flag help text. Add a startup log message when auth is disabled.
- **Phase:** 1
- **Files:** main.go
- **Dependencies:** TASK-004
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-7
>>>>>>> origin/integration
- **Failure Log:**

### TASK-009
- **Description:** Whitelist safe yt-dlp flags. In server/internal/process.go, replace the ineffective regex sanitizer with an explicit blocklist of dangerous flags: --exec, --exec-before-dl, --exec-after-dl, --config-location, --batch-file, --cookies-from-browser. Reject any Params entry that starts with these flags. Log rejected params.
- **Phase:** 1
- **Files:** server/internal/process.go
- **Dependencies:** TASK-001
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-8
>>>>>>> origin/integration
- **Failure Log:**

### TASK-010
- **Description:** Restrict CORS to configured origins. Add an `allowed_origins` field to Config struct (YAML: allowed_origins, type []string). In server.go, if allowed_origins is non-empty, use it in AllowOriginFunc. If empty, default to reflecting the request origin (current behavior) but log a warning at startup.
- **Phase:** 1
- **Files:** server/config/config.go, server/server.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-12
>>>>>>> origin/integration
- **Failure Log:**

### TASK-011
- **Description:** Fix SendFile and DownloadFile path validation. In filebrowser/handlers.go, replace strings.Contains with strings.HasPrefix after filepath.Clean on both the filename and root. Apply to both SendFile and DownloadFile handlers.
- **Phase:** 1
- **Files:** server/filebrowser/handlers.go
- **Dependencies:** TASK-006
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-16
>>>>>>> origin/integration
- **Failure Log:**

### TASK-012
- **Description:** Validate DownloadRequest.Path against download root. In server/internal/process.go Start(), after resolving the output path, verify it is within config.Instance().DownloadPath using filepath.Clean + strings.HasPrefix. Reject with error if outside.
- **Phase:** 1
- **Files:** server/internal/process.go
- **Dependencies:** TASK-001, TASK-009
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-13
>>>>>>> origin/integration
- **Failure Log:**

### TASK-013
- **Description:** Add auth middleware to /status endpoint. In server.go, wrap the /status route with middlewares.ApplyAuthenticationByConfig, matching the pattern used by /filebrowser and /twitch.
- **Phase:** 1
- **Files:** server/server.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-17
>>>>>>> origin/integration
- **Failure Log:**

### TASK-014
- **Description:** Add rate limiting to login endpoint. Add golang.org/x/time/rate as a dependency. Create a simple IP-based rate limiter middleware (10 requests/minute per IP). Apply to /auth/login route only.
- **Phase:** 1
- **Files:** server/middleware/ratelimit.go (create), server/server.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-21 (coordinator-assisted)
>>>>>>> origin/integration
- **Failure Log:**

## Phase 2: Stabilization

### TASK-015
- **Description:** Implement StatusErrored. In server/internal/common_types.go, StatusErrored is defined but never used. In process.go, when cmd.Wait() returns a non-nil error (non-zero exit code), set p.Progress.Status = StatusErrored instead of falling through to Complete(). Update Complete() to check exit status.
- **Phase:** 2
- **Files:** server/internal/process.go, server/internal/common_types.go
- **Dependencies:** TASK-001
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-18
>>>>>>> origin/integration
- **Failure Log:**

### TASK-016
- **Description:** Fix config precedence. CLI flags should override YAML config. In main.go, call c.LoadFile() BEFORE populating the config from flags. Then populate from flags, but only if the flag was explicitly set (use flag.Visit to detect which flags were provided).
- **Phase:** 2
- **Files:** main.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-14
>>>>>>> origin/integration
- **Failure Log:**

### TASK-017
- **Description:** Fix lockFileExists() bug. In server/dbutil/migrate.go, change `return os.IsExist(err)` to `return err == nil`. This fixes the lock file check so seed data isn't re-inserted on every startup.
- **Phase:** 2
- **Files:** server/dbutil/migrate.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-9
>>>>>>> origin/integration
- **Failure Log:**

### TASK-018
- **Description:** Delete dead code. Remove server/internal/balancer.go, server/internal/pool.go, server/internal/worker.go. Verify no imports reference them (go build confirms).
- **Phase:** 2
- **Files:** server/internal/balancer.go (delete), server/internal/pool.go (delete), server/internal/worker.go (delete)
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-10
>>>>>>> origin/integration
- **Failure Log:**

### TASK-019
- **Description:** Fix sidebar mislabeling. In the frontend drawer component, the three items sharing archiveButtonLabel need distinct labels. Filebrowser should use a "Files" label, Livestream should use a "Livestream" label. Add new i18n keys filesButtonLabel and livestreamButtonLabel to en_US.yaml and update the drawer.
- **Phase:** 2
- **Files:** frontend/src/components/Drawer.tsx (or equivalent), frontend/src/assets/i18n/en_US.yaml
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-22
>>>>>>> origin/integration
- **Failure Log:**

### TASK-020
- **Description:** Extend toast duration for errors. In the toast provider/atom, change error severity toasts to auto-close after 8 seconds instead of 2. Add a close/dismiss button to all toasts. Keep success toasts at 2 seconds.
- **Phase:** 2
- **Files:** frontend/src/providers/ToasterProvider.tsx, frontend/src/atoms/toast.ts
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-23
>>>>>>> origin/integration
- **Failure Log:**

## Phase 3: Architecture Simplification

### TASK-021
- **Description:** Make Service.Running use HTTP instead of WebSocket. In frontend/src/lib/rpcClient.ts, change the running() method to use sendHTTP() instead of this._socket$.next(). Update SocketSubscriber.tsx to poll via HTTP instead of WebSocket. This eliminates the WebSocket dependency for the core polling loop.
- **Phase:** 3
- **Files:** frontend/src/lib/rpcClient.ts, frontend/src/components/SocketSubscriber.tsx
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
=======
- **Status:** complete
- **Attempts:** 1
>>>>>>> origin/integration
- **Agent:** unassigned
- **Failure Log:**

### TASK-022
- **Description:** Replace EventBus with channels. Remove github.com/asaskevich/EventBus dependency. In server/internal/message_queue.go, replace the EventBus publish/subscribe with a Go channel. The downloadConsumer and metadataSubscriber become goroutines reading from the channel. Maintain semaphore-based concurrency control.
- **Phase:** 3
- **Files:** server/internal/message_queue.go, go.mod, go.sum
- **Dependencies:** TASK-018
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-19 (coordinator-assisted)
>>>>>>> origin/integration
- **Failure Log:**

### TASK-023
- **Description:** Fix formats.ParseURL data race. In server/formats/parser.go, the shared decodingError variable is written by two goroutines. Use separate error variables for each goroutine and combine after WaitGroup.Wait().
- **Phase:** 3
- **Files:** server/formats/parser.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-15
>>>>>>> origin/integration
- **Failure Log:**

### TASK-024
- **Description:** Fix subscription errors channel deadlock. In server/subscription/task/runner.go, the errors channel is written to but never read. Either add a consumer goroutine that logs errors, or remove the channel and handle errors inline in the fetcher.
- **Phase:** 3
- **Files:** server/subscription/task/runner.go
- **Dependencies:** none
<<<<<<< HEAD
- **Status:** pending
- **Attempts:** 0
- **Agent:** unassigned
=======
- **Status:** complete
- **Attempts:** 1
- **Agent:** worker-20
>>>>>>> origin/integration
- **Failure Log:**
