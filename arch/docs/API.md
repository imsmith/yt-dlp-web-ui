# yt-dlp-web-ui REST API Reference

Base path for the core REST API: `/api/v1`

All other route groups are mounted at the root level (e.g., `/archive`, `/filebrowser`, `/auth`, etc.).

---

## Authentication

Authentication is enforced when the server is configured with `RequireAuth` or `UseOpenId`.

### JWT Authentication (RequireAuth)

Supply the JWT token via **either**:

1. **Header**: `X-Authentication: <jwt-token>`
2. **Query parameter**: `?token=<jwt-token>`

The header is checked first. If empty, the query parameter is used as a fallback.

Tokens are signed with HS256 using the `JWT_SECRET` environment variable (minimum 32 bytes). Tokens expire 30 days after issuance.

### OpenID Connect Authentication (UseOpenId)

When OpenID is enabled, the `oid-token` cookie (set during the OpenID sign-in flow) is validated on each request.

### Error on authentication failure

```
HTTP/1.1 400 Bad Request
Content-Type: text/plain

<error message, e.g. "token expired", "invalid token">
```

---

## Error Responses

All endpoints return errors as plain text with an appropriate HTTP status code:

```
HTTP/1.1 <status>
Content-Type: text/plain; charset=utf-8

<error message>
```

Common status codes:

| Code | Meaning |
|------|---------|
| 400  | Bad request / invalid input / authentication failure |
| 403  | Path traversal or forbidden access |
| 404  | Resource not found (specific process/download) |
| 500  | Internal server error |

---

## Downloads

All endpoints under `/api/v1`. Authenticated when configured.

### Start Download

```
POST /api/v1/exec
```

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "path": "/downloads/music",
  "rename": "my-video.mp4",
  "params": ["-f", "bestvideo+bestaudio"]
}
```

- `url` (string, required): URL to download.
- `path` (string, optional): Subdirectory under the configured download path.
- `rename` (string, optional): Override the output filename.
- `params` (string[], optional): Extra yt-dlp arguments.

**Response (200):**
```json
"a1b2c3d4-e5f6-7890-abcd-ef1234567890"
```

Returns the process ID (UUID string).

---

### Start Playlist Download

```
POST /api/v1/execPlaylist
```

**Request:** Same schema as `POST /exec`.

**Response (200):**
```json
"ok"
```

Each playlist entry is enqueued as a separate download.

---

### Get Running Downloads

```
GET /api/v1/running
```

**Response (200):**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "progress": {
      "process_status": 1,
      "percentage": "45.2%",
      "speed": 5242880.0,
      "eta": 120.0
    },
    "info": {
      "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "title": "Video Title",
      "thumbnail": "https://i.ytimg.com/vi/.../default.jpg",
      "resolution": "1920x1080",
      "filesize_approx": 104857600,
      "vcodec": "avc1",
      "acodec": "mp4a",
      "ext": "mp4",
      "original_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "filename": "video.mp4",
      "created_at": "2026-03-19T10:00:00Z"
    },
    "output": {
      "savedFilePath": "/downloads/video.mp4"
    },
    "params": ["-f", "bestvideo+bestaudio"]
  }
]
```

`process_status` values: `0` = pending, `1` = downloading, `2` = completed, `3` = errored.

---

### Get Pending Download IDs

```
GET /api/v1/pending
```

**Response (200):**
```json
["a1b2c3d4-...", "b2c3d4e5-..."]
```

Returns an array of process ID strings currently in the queue.

---

### Get Download Progress

```
GET /api/v1/progress/{id}
```

- `{id}`: Process UUID.

**Response (200):**
```json
{
  "process_status": 1,
  "percentage": "72.5%",
  "speed": 3145728.0,
  "eta": 45.0
}
```

**Error (404):** Process not found.

---

### Kill Download

```
POST /api/v1/kill/{id}
```

- `{id}`: Process UUID.

**Response (200):**
```json
"ok"
```

**Error (404):** Process not found.

---

### Kill All Downloads

```
POST /api/v1/killAll
```

**Response (200):**
```json
"ok"
```

---

### Clear Download

```
POST /api/v1/clear/{id}
```

Removes a completed/errored download from the in-memory list.

- `{id}`: Process UUID.

**Response (200):**
```json
"ok"
```

---

### Clear All Completed Downloads

```
POST /api/v1/clearCompleted
```

**Response (200):**
```json
"ok"
```

---

### Get Available Formats

```
POST /api/v1/formats
```

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
}
```

**Response (200):**
```json
{
  "_type": "video",
  "formats": [
    {
      "format_id": "248",
      "format_note": "1080p",
      "fps": 30.0,
      "resolution": "1920x1080",
      "vcodec": "vp9",
      "acodec": "none",
      "filesize_approx": 52428800.0,
      "language": "en"
    }
  ],
  "best": {
    "format_id": "248+251",
    "format_note": "1080p",
    "fps": 30.0,
    "resolution": "1920x1080",
    "vcodec": "vp9",
    "acodec": "opus",
    "filesize_approx": 62914560.0,
    "language": "en"
  },
  "thumbnail": "https://i.ytimg.com/vi/.../maxresdefault.jpg",
  "title": "Video Title",
  "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "entries": []
}
```

If the URL is a playlist, `_type` will be `"playlist"` and `entries` will contain nested `Metadata` objects.

---

## Livestreams

All endpoints under `/api/v1`. Authenticated when configured.

### Start Livestream Recording

```
POST /api/v1/execLivestream
```

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=LIVE_ID"
}
```

**Response (200):**
```json
"ok"
```

---

### Get Livestream Progress

```
GET /api/v1/livestream/progress
```

**Response (200):**
```json
{
  "https://www.youtube.com/watch?v=LIVE_ID": {
    "status": 1,
    "waitTime": 0,
    "liveDate": "2026-03-19T12:00:00Z"
  }
}
```

Returns a map keyed by URL. `status` is an integer representing the livestream state. `waitTime` is a duration in nanoseconds. `liveDate` is when the stream is/was scheduled.

---

### Kill Livestream

```
POST /api/v1/livestream/kill
```

**Request:**
```json
{
  "url": "https://www.youtube.com/watch?v=LIVE_ID"
}
```

**Response (200):**
```json
"ok"
```

---

### Kill All Livestreams

```
POST /api/v1/livestream/killAll
```

**Response (200):**
```json
"ok"
```

---

## System

All endpoints under `/api/v1`. Authenticated when configured.

### Get Free Disk Space

```
GET /api/v1/freeSpace
```

**Response (200):**
```json
53687091200
```

Returns free space in bytes as a uint64.

---

### Get Directory Tree

```
GET /api/v1/directoryTree
```

**Response (200):**
```json
["/downloads", "/downloads/music", "/downloads/videos"]
```

Returns subdirectories under the configured download path. Returns `[]` if none.

---

### Update yt-dlp Binary

```
POST /api/v1/updateBinary
```

**Response (200):**
```json
"ok"
```

Triggers an update of the yt-dlp executable.

---

### Get Version

```
GET /api/v1/version
```

**Response (200):**
```json
{
  "rpcVersion": "3.2.6",
  "ytdlpVersion": "2025.01.15\n"
}
```

---

## Cookies

All endpoints under `/api/v1`. Authenticated when configured.

### Get Cookies

```
GET /api/v1/cookies
```

**Response (200):**
```json
{
  "cookies": "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\t..."
}
```

Returns the contents of `cookies.txt` as a string.

---

### Set Cookies

```
POST /api/v1/cookies
```

**Request:**
```json
{
  "cookies": "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\t..."
}
```

**Response (200):**
```json
"ok"
```

---

### Delete Cookies

```
DELETE /api/v1/cookies
```

**Response (200):**
```json
"ok"
```

Clears the cookies file by writing an empty string.

---

## Templates

Custom yt-dlp argument templates. All endpoints under `/api/v1`. Authenticated when configured.

### Create Template

```
POST /api/v1/template
```

**Request:**
```json
{
  "name": "Audio Only",
  "content": "-x --audio-format mp3"
}
```

Both `name` and `content` are required (non-empty). Returns 400 if either is missing.

**Response (200):**
```json
"ok"
```

---

### List Templates

```
GET /api/v1/template/all
```

**Response (200):**
```json
[
  {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "name": "Audio Only",
    "content": "-x --audio-format mp3"
  }
]
```

---

### Update Template

```
PATCH /api/v1/template
```

**Request:**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "name": "Audio Only (Updated)",
  "content": "-x --audio-format opus"
}
```

**Response (200):**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "name": "Audio Only (Updated)",
  "content": "-x --audio-format opus"
}
```

---

### Delete Template

```
DELETE /api/v1/template/{id}
```

- `{id}`: Template UUID.

**Response (200):**
```json
"ok"
```

---

## Archive

All endpoints under `/archive`. Authenticated when configured.

### List Archived Downloads

```
GET /archive?id=0&limit=50
```

**Query parameters:**

- `id` (int, optional): Cursor/starting row ID. Default: `0`.
- `limit` (int, optional): Max results to return. Default: `50`.

**Response (200):**
```json
{
  "first": 1,
  "next": 51,
  "data": [
    {
      "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "title": "Video Title",
      "path": "/downloads/video.mp4",
      "thumbnail": "https://i.ytimg.com/vi/.../default.jpg",
      "source": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "metadata": "{}",
      "created_at": "2026-03-19T10:00:00Z"
    }
  ]
}
```

---

### Create Archive Entry

```
POST /archive
```

**Request:**
```json
{
  "title": "Video Title",
  "path": "/downloads/video.mp4",
  "thumbnail": "https://i.ytimg.com/vi/.../default.jpg",
  "source": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "metadata": "{}"
}
```

**Response (200):**
```json
"ok"
```

---

### Soft Delete Archive Entry

```
DELETE /archive/soft/{id}
```

- `{id}`: Archive entry UUID.

**Response (200):**
```json
{
  "id": "a1b2c3d4-...",
  "title": "Video Title",
  "path": "/downloads/video.mp4",
  "thumbnail": "...",
  "source": "...",
  "metadata": "{}",
  "created_at": "2026-03-19T10:00:00Z"
}
```

Returns the deleted entry.

---

### Hard Delete Archive Entry

```
DELETE /archive/hard/{id}
```

- `{id}`: Archive entry UUID.

**Response (200):** Same shape as soft delete -- returns the deleted entry.

---

### Get Archive Cursor

```
GET /archive/cursor/{id}
```

- `{id}`: Archive entry UUID.

**Response (200):**
```json
42
```

Returns the integer cursor ID for the given entry.

---

## Subscriptions

All endpoints under `/subscriptions`. Authenticated when configured.

### List Subscriptions

```
GET /subscriptions?id=0&limit=50
```

**Query parameters:**

- `id` (int, optional): Cursor/starting row ID. Default: `0`.
- `limit` (int, optional): Max results to return. Default: `50`.

**Response (200):**
```json
{
  "first": 1,
  "next": 51,
  "data": [
    {
      "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "url": "https://www.youtube.com/playlist?list=PLxxxxxx",
      "params": "-f bestaudio",
      "cron_expression": "0 */6 * * *"
    }
  ]
}
```

---

### Create Subscription

```
POST /subscriptions
```

**Request:**
```json
{
  "url": "https://www.youtube.com/playlist?list=PLxxxxxx",
  "params": "-f bestaudio",
  "cron_expression": "0 */6 * * *"
}
```

**Response (200):**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "url": "https://www.youtube.com/playlist?list=PLxxxxxx",
  "params": "-f bestaudio",
  "cron_expression": "0 */6 * * *"
}
```

Returns the created subscription with its generated ID.

---

### Update Subscription

```
PATCH /subscriptions
```

**Request:**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "url": "https://www.youtube.com/playlist?list=PLxxxxxx",
  "params": "-f bestvideo",
  "cron_expression": "0 */12 * * *"
}
```

**Response (200):**
```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "url": "https://www.youtube.com/playlist?list=PLxxxxxx",
  "params": "-f bestvideo",
  "cron_expression": "0 */12 * * *"
}
```

---

### Delete Subscription

```
DELETE /subscriptions/{id}
```

- `{id}`: Subscription UUID.

**Response (200):**
```json
"ok"
```

---

### Get Subscription Cursor

```
GET /subscriptions/cursor
```

**Response (200):**
```json
42
```

Returns the integer cursor ID. (Note: the `{id}` URL param is read but the route is registered as `/cursor` without a param segment.)

---

## Filebrowser

All endpoints under `/filebrowser`. Authenticated when configured.

### List Downloaded Files

```
POST /filebrowser/downloaded
```

**Request:**
```json
{
  "subdir": "music",
  "orderBy": "modtime"
}
```

- `subdir` (string, optional): Subdirectory relative to the download root. Path traversal is rejected with 403.
- `orderBy` (string, optional): Set to `"modtime"` to sort by modification time (newest first).

**Response (200):**
```json
[
  {
    "name": "song.mp3",
    "path": "/downloads/music/song.mp3",
    "size": 5242880,
    "modTime": "2026-03-19T10:30:00Z",
    "isVideo": false,
    "isDirectory": false
  }
]
```

Hidden files (`.`-prefixed), `.part` files, and `.ytdl` files are excluded.

---

### Delete Downloaded File

```
POST /filebrowser/delete
```

**Request:**
```json
{
  "path": "/downloads/music/song.mp3"
}
```

Path must be within the configured download directory. Returns 403 if outside.

**Response (200):**
```json
"ok"
```

---

### Download File

```
GET /filebrowser/d/{id}
```

- `{id}`: Base64-encoded, URL-encoded absolute file path.

Returns the file as `application/octet-stream` with a `Content-Disposition` header. Path must be within the download directory; returns 401 if outside.

---

### Stream/View File

```
GET /filebrowser/v/{id}
```

- `{id}`: Base64-encoded, URL-encoded absolute file path.

Serves the file directly via `http.ServeFile` (supports range requests for video streaming). Path must be within the download directory; returns 401 if outside.

---

### Bulk Download Completed

```
GET /filebrowser/bulk
```

Returns a ZIP archive containing all completed downloads. The response has:

- `Content-Type: application/zip`
- `Content-Disposition: inline; filename=download-archive-<RFC3339-timestamp>.zip`

Returns an empty response if no downloads are completed.

---

## Auth

### Login (JWT)

```
POST /auth/login
```

Rate-limited.

**Request:**
```json
{
  "username": "admin",
  "password": "secret"
}
```

**Response (200):**
```json
"eyJhbGciOiJIUzI1NiIs..."
```

Returns the JWT token string. Token expires in 30 days.

**Error (400):** Invalid username or password.

---

### Logout (JWT)

```
GET /auth/logout
```

Clears the `jwt-yt-dlp-webui` cookie by setting it to expire immediately.

---

### OpenID Connect Login

```
GET /auth/openid/login
```

Redirects to the configured OpenID provider's authorization endpoint. Sets `state` and `nonce` cookies.

---

### OpenID Connect Sign-In Callback

```
GET /auth/openid/signin
```

OAuth2 callback endpoint. Validates state, exchanges code for token, verifies nonce, checks email against the whitelist (if configured), and sets the `oid-token` cookie.

**Response (200):** Plain text success message.

**Error (400):** Authentication failure (state mismatch, nonce mismatch, email not in ACL, etc.).

---

### OpenID Connect Logout

```
GET /auth/openid/logout
```

Clears `oid-token`, `state`, and `nonce` cookies.

---

## Logs

All endpoints under `/log`. Authenticated when configured.

### WebSocket Log Stream

```
GET /log/ws
```

Upgrades to a WebSocket connection. Sends JSON log messages as they occur:

```json
{
  "level": "INFO",
  "msg": "download started",
  "time": "2026-03-19T10:00:00Z"
}
```

Connection stays open until the client disconnects.

---

### SSE Log Stream

```
GET /log/sse
```

Server-Sent Events stream. Each event:

```
event: log
data: {"level":"INFO","msg":"download started","time":"2026-03-19T10:00:00Z"}
```

Headers set:
- `Content-Type: text/event-stream`
- `Cache-Control: no-cache`
- `Connection: keep-alive`

---

## Status

All endpoints under `/status`. Authenticated when configured.

### Get System Status

```
GET /status
```

**Response (200):**
```json
{
  "downloading": 3,
  "pending": 5,
  "completed": 12,
  "download_speed": 10485760
}
```

- `downloading` (int): Number of active downloads.
- `pending` (int): Number of queued downloads.
- `completed` (int): Number of finished downloads.
- `download_speed` (int): Aggregate download speed in bytes/second.

---

## Twitch

All endpoints under `/twitch`. Authenticated when configured.

### List Monitored Users

```
GET /twitch/users
```

**Response (200):**
```json
["streamer1", "streamer2"]
```

Returns `[]` if no users are monitored.

---

### Add Monitored User

```
POST /twitch/user
```

**Request:**
```json
{
  "user": "streamer1"
}
```

**Response (200):**
```json
"ok"
```

---

### Remove Monitored User

```
DELETE /twitch/user/{user}
```

- `{user}`: Twitch username string.

**Response (200):**
```json
"ok"
```

**Error (400):** Empty user parameter.

---

## Endpoint Summary

| Method | Path | Category |
|--------|------|----------|
| POST | `/api/v1/exec` | Downloads |
| POST | `/api/v1/execPlaylist` | Downloads |
| GET | `/api/v1/running` | Downloads |
| GET | `/api/v1/pending` | Downloads |
| GET | `/api/v1/progress/{id}` | Downloads |
| POST | `/api/v1/kill/{id}` | Downloads |
| POST | `/api/v1/killAll` | Downloads |
| POST | `/api/v1/clear/{id}` | Downloads |
| POST | `/api/v1/clearCompleted` | Downloads |
| POST | `/api/v1/formats` | Downloads |
| POST | `/api/v1/execLivestream` | Livestreams |
| GET | `/api/v1/livestream/progress` | Livestreams |
| POST | `/api/v1/livestream/kill` | Livestreams |
| POST | `/api/v1/livestream/killAll` | Livestreams |
| GET | `/api/v1/freeSpace` | System |
| GET | `/api/v1/directoryTree` | System |
| POST | `/api/v1/updateBinary` | System |
| GET | `/api/v1/version` | System |
| GET | `/api/v1/cookies` | Cookies |
| POST | `/api/v1/cookies` | Cookies |
| DELETE | `/api/v1/cookies` | Cookies |
| POST | `/api/v1/template` | Templates |
| PATCH | `/api/v1/template` | Templates |
| GET | `/api/v1/template/all` | Templates |
| DELETE | `/api/v1/template/{id}` | Templates |
| GET | `/archive` | Archive |
| GET | `/archive/cursor/{id}` | Archive |
| POST | `/archive` | Archive |
| DELETE | `/archive/soft/{id}` | Archive |
| DELETE | `/archive/hard/{id}` | Archive |
| GET | `/subscriptions` | Subscriptions |
| GET | `/subscriptions/cursor` | Subscriptions |
| POST | `/subscriptions` | Subscriptions |
| PATCH | `/subscriptions` | Subscriptions |
| DELETE | `/subscriptions/{id}` | Subscriptions |
| POST | `/filebrowser/downloaded` | Filebrowser |
| POST | `/filebrowser/delete` | Filebrowser |
| GET | `/filebrowser/d/{id}` | Filebrowser |
| GET | `/filebrowser/v/{id}` | Filebrowser |
| GET | `/filebrowser/bulk` | Filebrowser |
| POST | `/auth/login` | Auth |
| GET | `/auth/logout` | Auth |
| GET | `/auth/openid/login` | Auth |
| GET | `/auth/openid/signin` | Auth |
| GET | `/auth/openid/logout` | Auth |
| GET | `/log/ws` | Logs |
| GET | `/log/sse` | Logs |
| GET | `/status` | Status |
| GET | `/twitch/users` | Twitch |
| POST | `/twitch/user` | Twitch |
| DELETE | `/twitch/user/{user}` | Twitch |
