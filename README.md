# yt-dlp Web UI

A self-hosted web interface for [yt-dlp](https://github.com/yt-dlp/yt-dlp). Single binary, embedded React frontend, no external services required.

## Features

- Single video and playlist downloads with format selection
- Livestream monitoring (wait-for-live, then download)
- Twitch stream monitoring via Helix API
- Cron-based channel subscriptions (auto-download new videos)
- File browser with video playback, download, and deletion
- Download archive with search and pagination
- Saved download templates (argument presets)
- Real-time progress via Server-Sent Events
- Authentication via JWT or OpenID Connect
- i18n (15 languages)
- yt-dlp binary self-update

## Quick Start

### Docker

```yaml
services:
  yt-dlp-webui:
    image: ghcr.io/imsmith/yt-dlp-web-ui
    ports:
      - 3033:3033
    volumes:
      - ./downloads:/downloads
      - ./config:/config
    environment:
      - JWT_SECRET=your-secret-here-minimum-32-bytes
    restart: unless-stopped
```

### Binary

Requirements: `yt-dlp` and `ffmpeg` in PATH.

```bash
# Build frontend
cd frontend && pnpm install && pnpm build && cd ..

# Build binary
go build -o yt-dlp-web-ui .

# Run
./yt-dlp-web-ui --out ./downloads --auth --user admin --pass changeme
```

Access the UI at `http://localhost:3033`.

## Configuration

Configuration is loaded from CLI flags, then merged with a YAML config file. CLI flags override YAML values.

### CLI Flags

| Flag | Default | Description |
|------|---------|-------------|
| `-host` | `0.0.0.0` | Listen address (prefix with `/` for Unix socket) |
| `-port` | `3033` | Listen port |
| `-qs` | `2` | Concurrent download limit |
| `-conf` | `./config.yml` | Config file path |
| `-out` | `.` | Download output directory |
| `-driver` | `yt-dlp` | yt-dlp binary path |
| `-session` | `.` | Session file directory |
| `-db` | `local.db` | SQLite database path |
| `-auth` | `true` | Require authentication |
| `-user` | `$USERNAME` | Auth username |
| `-pass` | `$PASSWORD` | Auth password |

### Environment Variables

| Variable | Description |
|----------|-------------|
| `JWT_SECRET` | **Required when auth is enabled.** HMAC signing key for JWT tokens. Must be at least 32 bytes. |
| `USERNAME` | Default value for `-user` flag |
| `PASSWORD` | Default value for `-pass` flag |

### YAML Config

```yaml
host: "0.0.0.0"
port: 3033
downloadPath: "/downloads"
downloaderPath: "yt-dlp"
queue_size: 2
require_auth: true
username: "admin"
password: "changeme"
local_database_path: "/config/local.db"
session_file_path: "/config"
base_url: ""                  # URL prefix for reverse proxy
auto_archive: true            # Auto-archive completed downloads
allowed_origins:              # CORS allowed origins (empty = allow all)
  - "https://your-domain.com"

# OpenID Connect (optional)
use_openid: false
openid_provider_url: ""
openid_client_id: ""
openid_client_secret: ""
openid_redirect_url: ""
openid_email_whitelist: []

# Twitch monitoring (optional)
twitch:
  client_id: ""
  client_secret: ""
  check_interval: 5m
```

## API

Full REST API documentation is available at [arch/docs/API.md](arch/docs/API.md).

The API is served at `/api/v1/`. All endpoints accept and return JSON. Authentication is via the `X-Authentication` header with a JWT token.

Real-time download progress is available via Server-Sent Events at `GET /api/v1/events`.

## Architecture

See [arch/docs/](arch/docs/) for detailed architecture documentation.

**Backend:** Go with chi router, SQLite (pure Go driver), no CGO required.

**Frontend:** React 19, TypeScript, Material UI, Jotai state management.

**Communication:** REST API + Server-Sent Events for real-time updates.

## Development

### Prerequisites

- Go 1.24+
- Node.js 22+ with pnpm
- yt-dlp and ffmpeg (for runtime)

### Build

```bash
cd frontend && pnpm install && pnpm build && cd ..
go build -o yt-dlp-web-ui .
```

### Run in Development

```bash
# Terminal 1: backend
go run . --out ./downloads --auth=false

# Terminal 2: frontend dev server
cd frontend && pnpm dev
```

### Test

```bash
go test ./...
```

## License

GPL-3.0
