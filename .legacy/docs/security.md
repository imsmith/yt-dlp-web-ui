# Security Audit: yt-dlp-web-ui

**Date:** 2026-03-17
**Auditor:** Forensic review of inherited codebase (commit e0ebe9a)
**Scope:** Full server-side Go codebase

---

## Executive Summary

This application has serious security deficiencies. Authentication is optional by default and trivially bypassed when enabled. The command execution surface accepts user-controlled parameters with inadequate sanitization. CORS is configured to accept all origins with credentials. The filebrowser has path traversal vulnerabilities. Multiple WebSocket upgraders skip origin checks entirely. Secrets management is nonexistent -- JWT signing keys can be empty strings.

If this application is exposed to the internet in its current state, it is effectively an unauthenticated remote command execution service constrained only by yt-dlp's argument parser.

---

## 1. Authentication System

### 1.1 Authentication is OFF by default — CRITICAL

**Files:** `server/server.go:210-217`, `main.go:61`, `server/middleware/utils.go`

`RequireAuth` defaults to `false`. The `-auth` flag must be explicitly passed, or `require_auth: true` set in the YAML config. Without it, every endpoint behind `ApplyAuthenticationByConfig` is wide open. The `/status` endpoint has NO auth middleware applied at all (server.go line 248).

`ApplyAuthenticationByConfig` in `utils.go` checks `config.Instance().RequireAuth` and `config.Instance().UseOpenId` at request time. If neither is true, the `next` handler is returned directly -- no authentication whatsoever.

**Rating: CRITICAL** -- Default-open authentication on a tool that executes system commands.

### 1.2 JWT_SECRET can be empty — CRITICAL

**Files:** `server/middleware/jwt.go:18`, `server/user/handlers.go:45`

The JWT signing key is `os.Getenv("JWT_SECRET")`. If this environment variable is unset, the signing key is an empty byte slice `[]byte("")`. The `golang-jwt` library will happily sign and validate tokens with an empty key. Any attacker who knows (or guesses) this will forge arbitrary tokens.

There is no validation at startup that `JWT_SECRET` is set, non-empty, or has sufficient entropy.

**Rating: CRITICAL** -- Empty signing key allows trivial token forgery.

### 1.3 Token passed in query string — HIGH

**File:** `server/middleware/jwt.go:45-48`

The `Authenticated` middleware falls back to `r.URL.Query().Get("token")` if the `X-Authentication` header is empty. Tokens in query strings end up in:
- Server access logs
- Browser history
- Referer headers
- Proxy logs
- Any intermediary that logs URLs

**Rating: HIGH** -- Token leakage via URL logging.

### 1.4 Token expiry is 30 days, no revocation — MEDIUM

**File:** `server/user/handlers.go:38`

Tokens are valid for 30 days (`time.Hour * 24 * 30`). There is no token revocation mechanism, no refresh token rotation, no server-side session store. A leaked token is valid for a month with no way to invalidate it short of changing `JWT_SECRET` (which invalidates all tokens).

**Rating: MEDIUM**

### 1.5 Custom expiry claim instead of standard `exp` — LOW

**Files:** `server/user/handlers.go:41`, `server/middleware/jwt.go:24-30`

The code uses a custom `expiresAt` claim (RFC3339 string) instead of the standard JWT `exp` claim (Unix timestamp). The `golang-jwt` library has built-in expiry validation for `exp`, but that is bypassed here. The manual parsing with `time.Parse` then `time.Now().After()` is functionally equivalent but non-standard, fragile, and untested against edge cases (timezone handling, clock skew).

**Rating: LOW**

### 1.6 Logout does not invalidate token — MEDIUM

**File:** `server/user/handlers.go:57-68`

`Logout` clears a cookie named `jwt-yt-dlp-webui`, but the `Authenticated` middleware reads from `X-Authentication` header or query string -- not from cookies. The logout is cosmetic. The token remains valid until its 30-day expiry.

**Rating: MEDIUM**

### 1.7 Credentials from environment variables and CLI flags — MEDIUM

**File:** `main.go:32-33, 62-63`

Username and password come from `USERNAME`/`PASSWORD` environment variables or `-user`/`-pass` CLI flags. CLI flags are visible in `/proc/<pid>/cmdline` on Linux. No password complexity requirements. No default credential warning.

**Rating: MEDIUM**

---

## 2. OpenID Connect

### 2.1 OIDC cookie Secure flag depends on TLS termination — MEDIUM

**File:** `server/openid/handler.go:38, 48, 128`

The `Secure` flag on state, nonce, and oid-token cookies is set to `r.TLS != nil`. If TLS is terminated at a reverse proxy (the common case), `r.TLS` is nil and cookies are sent over plain HTTP. This allows cookie theft via network sniffing.

**Rating: MEDIUM**

### 2.2 OIDC token stored in cookie without MaxAge — LOW

**File:** `server/openid/handler.go:126-131`

The `oid-token` cookie in `SingIn` has no `MaxAge` or `Expires` set (the XXX comment acknowledges this). It becomes a session cookie that dies when the browser closes, which is actually safer than the 30-day JWT tokens. But it is clearly unintentional.

**Rating: LOW**

### 2.3 Email whitelist is optional — INFORMATIONAL

**File:** `server/openid/handler.go:90-93`

If `openid_email_whitelist` is empty, any user who can authenticate against the OIDC provider gets access. This is by design, but worth documenting -- the access control boundary is the OIDC provider's user base, which may be broader than intended (e.g., entire Google Workspace domain).

**Rating: INFORMATIONAL**

### 2.4 OIDC client secret in plaintext YAML — MEDIUM

**File:** `server/config/config.go:30`

`OpenIdClientSecret` is stored in the YAML config file as plaintext. No support for environment variable interpolation, secret managers, or encrypted config values.

**Rating: MEDIUM**

---

## 3. Authorization / Route Protection

### 3.1 Inconsistent auth application across routes — HIGH

Complete route map with auth status:

| Route | Auth Middleware | Status |
|-------|----------------|--------|
| `/` (frontend) | NONE | Open |
| `/openapi` (swagger) | NONE | Open |
| `/filebrowser/*` | `ApplyAuthenticationByConfig` | Conditional |
| `/archive/*` | Inline check in archive handler | Conditional |
| `/auth/*` | NONE | Open (by design) |
| `/rpc/*` | Inline check in rpc container | Conditional |
| `/api/v1/*` | Inline check in rest container | Conditional |
| `/log/*` | Inline check in logging handler | Conditional |
| `/status/` | **NONE** | **Always open** |
| `/subscriptions/*` | Inline check in subscription handler | Conditional |
| `/twitch/*` | `ApplyAuthenticationByConfig` | Conditional |

The `/status` endpoint (server.go line 248) has NO authentication middleware at all. It exposes the internal state of the memory database -- active downloads, process status, URLs being downloaded. This is information disclosure even when auth is enabled.

When `RequireAuth` is false (the default), every "Conditional" route above is unauthenticated.

**Rating: HIGH** -- `/status` is always unauthenticated; everything else is open by default.

---

## 4. CORS Configuration

### 4.1 AllowOriginFunc returns true for all origins with credentials — CRITICAL

**File:** `server/server.go:183-197`

```go
AllowOriginFunc: func(r *http.Request, origin string) bool {
    return true
},
AllowedHeaders:   []string{"*"},
AllowCredentials: true,
```

This is the worst possible CORS configuration. It allows any website on the internet to make credentialed cross-origin requests to this server. Combined with the default-off authentication, any malicious webpage visited by a user on the same network can:
- Trigger downloads of arbitrary URLs
- Read/delete files from the download directory
- Execute yt-dlp with arbitrary parameters
- Access all API endpoints

The `go-chi/cors` library correctly refuses to set `Access-Control-Allow-Origin: *` when `AllowCredentials` is true, but the `AllowOriginFunc` returning true causes it to reflect the requesting origin -- which is functionally identical to a wildcard but bypasses the browser's credential restriction.

There is also a **dead code** CORS middleware in `server/middleware/cors.go` that sets `Access-Control-Allow-Origin: *` AND `Access-Control-Allow-Credentials: true` simultaneously -- which violates the CORS spec. This middleware is not currently mounted but indicates a pattern of misunderstanding CORS.

**Rating: CRITICAL** -- Enables cross-site attacks from any webpage.

---

## 5. Input Validation / Command Injection

### 5.1 Inadequate parameter sanitization for yt-dlp execution — CRITICAL

**File:** `server/internal/process.go:67-71`

The sanitization is:
```go
p.Params = slices.DeleteFunc(p.Params, func(e string) bool {
    match, _ := regexp.MatchString(`(\$\{)|(\&\&)`, e)
    return match
})
```

This blocks `${...}` and `&&` but the params are passed as direct arguments to `exec.Command`, not through a shell. So `${` and `&&` are not injection vectors in the first place -- `exec.Command` does not invoke a shell. The regex is security theater that blocks the wrong things.

The actual risk: user-supplied `Params []string` (from `DownloadRequest.Params`) are passed directly as arguments to yt-dlp. Dangerous yt-dlp flags that are NOT blocked include:

- **`--exec` / `--exec-before-dl`** -- Execute arbitrary shell commands after/before download. The code adds `--no-exec` to `baseParams`, but user params are appended AFTER baseParams via `params := append(baseParams, p.Params...)`. If yt-dlp honors the last occurrence, `--exec "arbitrary command"` in user params overrides `--no-exec` -- **this is remote code execution**.
- **`--config-location`** -- Load an arbitrary yt-dlp config file from disk
- **`--batch-file`** -- Read URLs from a local file (local file read primitive)
- **`--cookies-from-browser`** -- Exfiltrate browser cookies from the server
- **`--output-na-placeholder`** combined with write flags -- various file write primitives

The code checks for `-P` and `--paths` (lines 107-110) to avoid duplicate output path args, but does not treat this as a security boundary.

**Rating: CRITICAL** -- User-controlled yt-dlp arguments with potential for arbitrary command execution via `--exec` flag override.

### 5.2 Output path controllable by user — HIGH

**Files:** `server/internal/process.go:82-84`, `server/internal/common_types.go:58-59`

`DownloadRequest.Path` directly sets the output directory. There is no validation that the path is within the configured download directory. A user could set `Path` to `/etc/` or any writable location.

**Rating: HIGH** -- Arbitrary file write to any path the process user can access.

---

## 6. WebSocket Security

### 6.1 WebSocket upgraders accept all origins — HIGH

**Files:** `server/rpc/handlers.go:10-13`, `server/logging/handler.go:17-23`

Both WebSocket upgraders have:
```go
CheckOrigin: func(r *http.Request) bool {
    return true
},
```

Combined with the CORS policy, any webpage can establish a WebSocket connection and issue RPC commands (Exec, Kill, UpdateExecutable, etc.) or read server logs.

**Rating: HIGH**

### 6.2 WebSocket auth token via query string — HIGH

**File:** `server/middleware/jwt.go:47-48`

WebSocket connections cannot set custom headers from browser JavaScript. The fallback to `r.URL.Query().Get("token")` is likely for WebSocket auth. This means the JWT token appears in the WebSocket URL, subject to all the logging/leakage concerns noted in 1.3.

**Rating: HIGH** (combined with 1.3)

---

## 7. Secret Management

### 7.1 No secret management whatsoever — HIGH

| Secret | Storage | Risk |
|--------|---------|------|
| JWT_SECRET | Environment variable (may be empty) | Token forgery |
| USERNAME/PASSWORD | Env var or CLI flag | Visible in process list |
| OpenID Client Secret | Plaintext YAML | File access = compromise |
| Twitch Client Secret | Plaintext YAML | File access = compromise |
| cookies.txt | Plaintext file in CWD | Contains site auth cookies |

There is no integration with any secret management system. No encryption at rest. No secret rotation mechanism.

**Rating: HIGH**

### 7.2 cookies.txt written to working directory — MEDIUM

**File:** `server/rest/service.go:58-83`

`GetCookies` and `SetCookies` read/write `cookies.txt` in the current working directory with no access control beyond the route-level auth. These cookies may contain authentication tokens for YouTube, Twitch, or other sites. The file has no encryption and default filesystem permissions.

**Rating: MEDIUM**

---

## 8. File Operations

### 8.1 DeleteFile accepts arbitrary paths — CRITICAL

**File:** `server/filebrowser/handlers.go:120-135`

```go
func DeleteFile(w http.ResponseWriter, r *http.Request) {
    req := new(DeleteRequest)
    json.NewDecoder(r.Body).Decode(&req)
    os.Remove(req.Path)  // user-controlled path, NO validation
}
```

The `DeleteFile` handler takes a `Path` field from the JSON request body and passes it directly to `os.Remove`. There is zero path validation. An authenticated user (or anyone, if auth is disabled) can delete any file the process has permission to remove. This includes the application's own database, config file, or system files.

**Rating: CRITICAL** -- Arbitrary file deletion.

### 8.2 ListDownloaded has path traversal via SubDir — HIGH

**File:** `server/filebrowser/handlers.go:90-116`

```go
files, err := walkDir(filepath.Join(root, req.SubDir))
```

The `SubDir` field from the request is joined with the download root with no sanitization. A `SubDir` of `../../etc` would list `/etc`. The `walkDir` function then returns full file paths, names, and sizes -- a complete directory enumeration primitive.

**Rating: HIGH** -- Directory traversal / information disclosure.

### 8.3 SendFile / DownloadFile path check is bypassable — MEDIUM

**File:** `server/filebrowser/handlers.go:137-208`

Both handlers decode a base64 path and check:
```go
strings.Contains(filepath.Dir(filepath.Clean(filename)), filepath.Clean(root))
```

This is a substring check, not a prefix check. If the download root is `/downloads`, a path like `/not-downloads/../downloads/../etc/passwd` would pass because the cleaned directory path contains the string `/downloads`. The correct check would use `strings.HasPrefix` after cleaning both paths.

**Rating: MEDIUM** -- Path validation uses substring instead of prefix check.

### 8.4 Archive HardDelete removes files by path from database — MEDIUM

**File:** `server/archive/repository/repository.go:88-99`

`HardDelete` fetches the file path from the database and calls `os.Remove`. The path was originally set during download. If an attacker can manipulate archive database entries (via the `/archive` POST endpoint), they can arrange deletion of arbitrary files.

**Rating: MEDIUM**

---

## 9. Dependency Risks

**File:** `go.mod`

| Dependency | Version | Assessment |
|-----------|---------|------------|
| `gorilla/websocket` | v1.5.3 | Gorilla project is archived/unmaintained. No critical CVEs at this version but no future patches. |
| `golang-jwt/jwt/v5` | v5.2.1 | Current as of early 2025. Acceptable. |
| `go-chi/chi/v5` | v5.2.0 | Current. Acceptable. |
| `go-chi/cors` | v1.2.1 | Current. The library itself is fine; the configuration is the problem. |
| `modernc.org/sqlite` | v1.34.5 | Pure-Go SQLite. Generally safe. |
| `go-jose/go-jose/v4` | v4.0.4 | Used by OIDC. Current. |
| `asaskevich/EventBus` | 2020 commit | Very old, single-maintainer. No known CVEs but abandoned. |
| `golang.org/x/crypto` | v0.32.0 | Should be kept current. Check for advisories. |

**Rating: LOW** -- No known critical vulnerabilities, but `gorilla/websocket` and `EventBus` are unmaintained.

---

## 10. Twitch Integration

### 10.1 Twitch client credentials in plaintext config — MEDIUM

**Files:** `server/config/config.go:35-39`, `server/twitch/auth.go`

Twitch `client_id` and `client_secret` are stored in the YAML config. The `AuthenticationManager` holds them in memory as plain strings. OAuth client credentials grant is used (appropriate for server-to-server), but credential storage is weak.

**Rating: MEDIUM**

### 10.2 Twitch monitor user input not validated — LOW

**File:** `server/twitch/rest.go:15-31`

The `MonitorUserHandler` accepts a username from JSON and passes it to `m.Add()`. The username eventually reaches the Twitch API as a query parameter. No validation of the username format, but since it goes through `url.Values.Set()` in the HTTP client, injection into the Twitch API URL is not possible.

**Rating: LOW**

---

## 11. Database Security

### 11.1 SQLite with parameterized queries — INFORMATIONAL (positive)

**Files:** `server/archive/repository/repository.go`, `server/subscription/repository/repository.go`, `server/rest/service.go`

All SQL queries use parameterized queries (`?` placeholders). No string concatenation for SQL construction was found. This is correct and prevents SQL injection.

**Rating: INFORMATIONAL** -- Properly implemented.

### 11.2 No database access controls — LOW

The SQLite database file is stored at the path specified by `-db` flag (default `local.db` in the working directory). No file-level access controls are applied. No WAL mode explicitly set. No connection limits configured. The database stores templates, archive entries, and subscriptions -- no sensitive user data beyond file paths.

**Rating: LOW**

### 11.3 Migration lock file check is buggy — LOW

**File:** `server/dbutil/migrate.go:82-85`

```go
func lockFileExists() bool {
    _, err := os.Stat(lockFilePath)
    return os.IsExist(err)
}
```

`os.IsExist` checks if the error indicates the file already exists (from create/mkdir operations). `os.Stat` returns `nil` error when the file exists. The correct check is `!os.IsNotExist(err)` or `err == nil`. As written, `lockFileExists()` always returns `false`, meaning seed data gets re-inserted on every startup. Not a security vulnerability, but indicates carelessness in the codebase.

**Rating: LOW**

---

## 12. Additional Findings

### 12.1 Swagger/OpenAPI docs publicly accessible — LOW

**File:** `server/server.go:207`

The OpenAPI spec is mounted at `/openapi` with no authentication. This provides attackers with a complete API map.

**Rating: LOW**

### 12.2 Error messages leak internal details — LOW

Throughout the codebase, raw error messages are returned to clients via `http.Error(w, err.Error(), ...)`. These can expose file paths, database errors, and internal state.

**Rating: LOW**

### 12.3 No rate limiting — MEDIUM

There is no rate limiting on any endpoint. The login endpoint (`/auth/login`) is vulnerable to brute-force attacks. The download execution endpoints could be used for resource exhaustion.

**Rating: MEDIUM**

### 12.4 No TLS — INFORMATIONAL

The server binds to a plain TCP socket. TLS termination is expected to be handled externally (reverse proxy). This is acceptable for deployment behind nginx/caddy/traefik, but the application has no way to enforce HTTPS-only access.

**Rating: INFORMATIONAL**

---

## Summary by Severity

| Severity | Count | Findings |
|----------|-------|----------|
| **CRITICAL** | 5 | Default-off auth (1.1), Empty JWT secret (1.2), CORS allow-all with credentials (4.1), Command injection via yt-dlp params (5.1), Arbitrary file deletion (8.1) |
| **HIGH** | 6 | Token in query string (1.3), Unauthenticated /status (3.1), Path traversal in ListDownloaded (8.2), User-controlled output path (5.2), WebSocket origin bypass (6.1/6.2), No secret management (7.1) |
| **MEDIUM** | 9 | Token no-revocation (1.4), Logout broken (1.6), Credentials in env/flags (1.7), OIDC cookie Secure flag (2.1), OIDC secret in plaintext (2.4), SendFile path check (8.3), Archive HardDelete (8.4), cookies.txt (7.2), No rate limiting (12.3), Twitch creds plaintext (10.1) |
| **LOW** | 7 | Custom JWT claim (1.5), OIDC no MaxAge (2.2), Dependencies (9), Twitch user input (10.2), SQLite no ACL (11.2), Migration bug (11.3), Swagger public (12.1), Error leakage (12.2) |
| **INFORMATIONAL** | 3 | OIDC whitelist optional (2.3), SQL injection absent (11.1), No TLS (12.4) |

---

## Recommendations (Priority Order)

1. **Require authentication by default.** Flip `RequireAuth` to `true`. Make users explicitly opt out.
2. **Validate JWT_SECRET at startup.** Refuse to start if the secret is empty or shorter than 32 bytes.
3. **Whitelist yt-dlp parameters.** Maintain an allowlist of safe flags. Block `--exec`, `--exec-before-dl`, `--config-location`, `--batch-file`, `--cookies-from-browser` at minimum. The current regex-based blocklist is security theater.
4. **Fix CORS.** Set explicit allowed origins. Remove `AllowCredentials: true` or restrict `AllowOriginFunc` to specific domains.
5. **Validate all file paths.** Use `filepath.Rel` or `strings.HasPrefix` after `filepath.Clean` to ensure paths stay within the download root. Apply to DeleteFile, ListDownloaded, SendFile, DownloadFile.
6. **Validate output path.** Ensure `DownloadRequest.Path` is within the configured download directory.
7. **Remove token from query string.** Use cookie-based auth for WebSockets or implement a short-lived ticket exchange.
8. **Add rate limiting** to login and download endpoints.
9. **Apply auth to /status endpoint.**
10. **Set SameSite=Strict on all cookies.** Add Secure flag regardless of TLS termination (configure via env var).
