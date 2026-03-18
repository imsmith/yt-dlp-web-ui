# yt-dlp-web-ui: Frontend Usability Analysis

Forensic analysis of the React frontend. No documentation existed. Everything below is derived from reading every source file in `frontend/src/`.

---

## 1. Application Structure

### Technology Stack
- React 18 with TypeScript
- Material UI (MUI) component library
- Jotai for state management (with localStorage persistence)
- RxJS for reactive streams and WebSocket handling
- fp-ts for functional error handling (TaskEither, Option, Either)
- react-router-dom with hash routing (`createHashRouter`)
- react-virtuoso for virtualized table rendering
- Vite bundler (inferred from dynamic YAML imports)

### Routes

| Path | View | ErrorBoundary | Purpose |
|------|------|---------------|---------|
| `/` | Home | Yes | Active downloads dashboard |
| `/settings` | Settings | No | Application configuration |
| `/log` | Terminal | No | Server log viewer (SSE) |
| `/archive` | Archive | Yes | Download history with pagination |
| `/filebrowser` | Filebrowser | Yes | Browse downloaded files on disk |
| `/subscriptions` | Subscriptions | Yes | Scheduled channel monitoring |
| `/twitch` | Twitch | No | Twitch stream monitoring |
| `/monitor` | Livestream | No | Livestream wait-and-download |
| `/login` | Login | No | Authentication |
| `/error` | ErrorBoundary | N/A | Static error page |

### Navigation
- Collapsible sidebar drawer (240px, MUI Drawer)
- Sidebar items: Home, Archive (actually Filebrowser), Subscriptions, Twitch, Monitor (mislabeled as "Archive"), Logs, Settings, Theme toggler, Logout
- Fixed bottom footer bar showing: version chips, total download speed, connection status, free disk space
- No breadcrumbs. No indication of current active route in the sidebar.

### Layout Architecture
- `App.tsx`: Jotai Provider wrapping RouterProvider
- `Layout.tsx`: ThemeProvider, CssBaseline, AppBar, Drawer, Outlet, Footer, Toaster, SocketSubscriber
- All views lazy-loaded with `React.lazy()` and `Suspense` fallback (CircularProgress spinner)
- `SocketSubscriber` is a renderless component mounted at layout level that manages WebSocket connection

---

## 2. Core Workflows

### Download a Video
1. User lands on Home (`/`) -- sees "No active downloads" splash if queue is empty
2. Clicks the SpeedDial FAB (bottom-right floating action button) and selects "New download"
3. Full-screen DownloadDialog slides up from bottom
4. Enters URL in multiline text field (supports one URL per line)
5. Optionally: upload a `.txt` file of URLs via the file upload icon in the text field
6. Optionally: check "Download playlist" checkbox
7. Optionally (if enabled in settings): custom filename, custom file extension (mp4/mkv/auto), custom download path (autocomplete from server directory tree), custom yt-dlp args, saved template selection
8. If format selection is enabled in settings: clicks "Select format" -- app fetches available formats from server, displays FormatsGrid with Best Quality / Video-only / Audio-only buttons. User picks format(s) then clicks "Download"
9. If format selection is disabled: clicks "Start" -- download begins immediately
10. Dialog closes, toast shows "Requested [url]"
11. Download card appears on Home with thumbnail, title, progress bar, speed, status chip
12. When complete: card shows green progress bar, "Completed" chip. Action buttons change from Stop to Clear/Download/View

### Download a Playlist
- Same flow as video download, but user checks "Download playlist" checkbox
- Format selection is explicitly not supported for playlists (toast warning if attempted)
- Uses `Service.ExecPlaylist` RPC method instead of `Service.Exec`
- Playlist URLs are stripped of `?list` suffix for single-video downloads

### Monitor a Livestream
1. Navigate to `/monitor` via sidebar (confusingly labeled "Archive" -- see Known UX Problems)
2. If no livestreams: sees "No livestreams monitored" empty state
3. Clicks SpeedDial FAB, selects "New download" (misleading label)
4. Full-screen LivestreamDialog: enter livestream URL, see info alert about `--wait-for-video 10` behavior
5. Clicks "Start" -- toast "Monitoring [url]", dialog closes
6. Table shows URL, status chip (Waiting/Downloading/Completed/Errored), time-to-live countdown, start date
7. Each row has a "Stop" button. SpeedDial has "Abort All"
8. Progress updates via RPC polling at configured interval

### Browse Downloaded Files
1. Navigate to `/filebrowser` (sidebar label: "Archive")
2. File list loads from server via POST to `/filebrowser/downloaded`
3. Files shown in a list with icons (folder/video/generic file), name, modification date, file size
4. Click a folder to navigate into it. `..` entry to go back up.
5. Click a file to open it in a new browser tab (video player)
6. Right-click a file for context menu: Download (saves to local machine) or Delete
7. Checkbox selection on files, SpeedDial with "Delete selected" action
8. Delete confirmation dialog lists files to be deleted

### Manage Subscriptions
1. Navigate to `/subscriptions` via sidebar
2. Empty state: "No subscriptions"
3. SpeedDial FAB with "New subscription" action
4. Full-screen dialog: enter Channel URL, select download template (if saved templates exist), enter cron expression (placeholder: `*/5 * * * *`)
5. Info alert: "Only the last video will be downloaded"
6. Warning: "This feature is still experimental"
7. Submit creates subscription. Table shows URL, Params, Cron expression, Actions (Edit/Delete)
8. Edit opens another full-screen dialog pre-filled with existing values
9. Paginated table with configurable rows per page (9, 10, 25, 50, 100)

### Twitch Integration
1. Navigate to `/twitch` via sidebar
2. Empty state reuses `NoSubscriptions` component ("No subscriptions" -- wrong label for Twitch)
3. SpeedDial FAB reuses `SubscriptionsSpeedDial` ("New subscription" -- wrong label)
4. Full-screen TwitchDialog: enter Twitch channel URL, info about enabling via wiki
5. Submit extracts username from URL, POSTs to `/twitch/user`
6. Users displayed as deletable Chips

### Configure Settings
1. Navigate to `/settings` via sidebar
2. Single monolithic Settings page (developer comment: "NEED ABSOLUTELY TO BE SPLIT IN MULTIPLE COMPONENTS")
3. Sections: Server connection, Appearance, General Download Settings, Overrides, Cookies, yt-dlp binary update

---

## 3. UI Components Inventory

### Layout Components
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| AppBar | `components/AppBar.tsx` | `open?: boolean` | Styled MUI AppBar, shifts on drawer open |
| Drawer | `components/Drawer.tsx` | (standard MUI Drawer) | Collapsible 240px sidebar |
| Footer | `components/Footer.tsx` | none | Fixed bottom bar: version, speed, connection, disk space |
| ThemeToggler | `components/ThemeToggler.tsx` | none | Sidebar button cycling system/light/dark |
| Logout | `components/Logout.tsx` | none | Sidebar button, clears token, navigates to /login |
| SocketSubscriber | `components/SocketSubscriber.tsx` | none | Renderless: WebSocket connection, download state updates, error routing |

### Home / Downloads
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| Splash | `components/Splash.tsx` | none | "No active downloads" empty state |
| Downloads | `components/Downloads.tsx` | none | Switch between grid/table view based on setting |
| DownloadsGridView | `components/DownloadsGridView.tsx` | none | Grid of DownloadCards |
| DownloadsTableView | `components/DownloadsTableView.tsx` | none | Virtualized table of downloads (react-virtuoso) |
| DownloadCard | `components/DownloadCard.tsx` | `download: RPCResult, onStop, onCopy` | Card with thumbnail, progress, actions |
| HomeActions | `components/HomeActions.tsx` | none | Hosts DownloadDialog and TemplatesEditor |
| HomeSpeedDial | `components/HomeSpeedDial.tsx` | `onDownloadOpen, onEditorOpen` | FAB with: new download, templates editor, abort all, clear completed, bulk download zip, toggle view |
| ResolutionBadge | `components/ResolutionBadge.tsx` | `resolution?: string` | Icon for 720p/1080p/4K/8K |
| LoadingBackdrop | `components/LoadingBackdrop.tsx` | `isLoading: boolean` | Full-screen spinner overlay |

### Download Dialog
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| DownloadDialog | `components/DownloadDialog.tsx` | `open, onClose, onDownloadStart` | Full-screen dialog for new downloads |
| FormatsGrid | `components/FormatsGrid.tsx` | `downloadFormats, on*Selected, onSubmit, onClear, picked*Format` | Format selection UI (best/video/audio) |
| ExtraDownloadOptions | `components/ExtraDownloadOptions.tsx` | none | Saved templates autocomplete dropdown |
| CustomArgsTextField | `components/CustomArgsTextField.tsx` | none | Custom yt-dlp arguments text field |
| CookiesTextField | `components/CookiesTextField.tsx` | none | Netscape cookie editor with validation |
| TemplatesEditor | `components/TemplatesEditor.tsx` | `open, onClose` | Full-screen dialog for CRUD on templates |
| TemplateTextField | `components/TemplateTextField.tsx` | `template, onChange, onDelete` | Single template row with edit/delete |

### Archive
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| ArchiveCard | `components/ArchiveCard.tsx` | `entry, onDelete, onHardDelete` | Card with thumbnail, title, date, actions (view/download/soft delete/hard delete) |
| EmptyArchive | `components/EmptyArchive.tsx` | none | "Empty Archive" placeholder |

### Subscriptions
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| SubscriptionsDialog | `components/subscriptions/SubscriptionsDialog.tsx` | `open, onClose` | Full-screen dialog to create subscription |
| SubscriptionsEditDialog | `components/subscriptions/SubscriptionsEditDialog.tsx` | `subscription, onClose` | Full-screen dialog to edit subscription |
| SubscriptionsSpeedDial | `components/subscriptions/SubscriptionsSpeedDial.tsx` | `onOpen` | FAB with "New subscription" action |
| NoSubscriptions | `components/subscriptions/NoSubscriptions.tsx` | none | "No subscriptions" empty state |

### Livestream
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| LivestreamDialog | `components/livestream/LivestreamDialog.tsx` | `open, onClose` | Full-screen dialog to add livestream URL |
| LivestreamSpeedDial | `components/livestream/LivestreamSpeedDial.tsx` | `onOpen, onStopAll` | FAB with add + abort all |
| NoLivestreams | `components/livestream/NoLivestreams.tsx` | none | "No livestreams monitored" empty state |

### Twitch
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| TwitchDialog | `components/twitch/TwitchDialog.tsx` | `open, onClose` | Full-screen dialog to add Twitch channel |
| TwitchIcon | `components/TwitchIcon.tsx` | none | Inline SVG Twitch logo |

### Status Indicators
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| FreeSpaceIndicator | `components/FreeSpaceIndicator.tsx` | none | Disk space display in footer |
| VersionIndicator | `components/VersionIndicator.tsx` | none | UI/RPC/yt-dlp version chips in footer |
| UpdateBinaryButton | `components/UpdateBinaryButton.tsx` | none | Button to update yt-dlp binary |
| LogTerminal | `components/LogTerminal.tsx` | none | SSE-fed log viewer (black terminal style, 500-line buffer) |

### Error
| Component | File | Props | Purpose |
|-----------|------|-------|---------|
| ErrorBoundary | `components/ErrorBoundary.tsx` | none | Static error page with links to Settings and Login |

---

## 4. State Management

### Jotai Atoms

**Settings atoms** (`atoms/settings.ts`) -- all persisted via `atomWithStorage` to localStorage:

| Atom | localStorage Key | Default | Purpose |
|------|-----------------|---------|---------|
| `languageState` | `language` | `'english'` | UI language |
| `themeState` | `theme` | `'system'` | Theme preference (light/dark/system) |
| `serverAddressState` | `server-addr` | `window.location.hostname` | Backend server address |
| `serverPortState` | `server-port` | `window.location.port` | Backend server port |
| `latestCliArgumentsState` | `cli-args` | `'--no-mtime'` | Default CLI args (NOT used in download flow -- see problems) |
| `formatSelectionState` | `format-selection` | `false` | Enable format picker |
| `fileRenamingState` | `file-renaming` | `false` | Enable custom filenames |
| `autoFileExtensionState` | `auto-file-extension` | `false` | Auto-append extension |
| `pathOverridingState` | `path-overriding` | `false` | Enable custom download path |
| `enableCustomArgsState` | `enable-custom-args` | `false` | Show custom args field |
| `listViewState` | `listview` | `false` | Table vs grid view toggle |
| `servedFromReverseProxyState` | `reverseProxy` | `false` (or `true` if port is empty) | Reverse proxy mode |
| `servedFromReverseProxySubDirState` | `reverseProxySubDir` | `''` | Reverse proxy subdirectory |
| `appTitleState` | `appTitle` | `'yt-dlp Web UI'` | Browser tab / AppBar title |
| `accentState` | `accent-color` | `'default'` | Color accent (default blue / red) |

**Derived atoms** (computed, not stored):
- `serverAddressAndPortState` -- combines address + port, handles reverse proxy paths
- `serverURL` -- full URL with protocol
- `rpcWebSocketEndpoint` -- WebSocket URL for RPC
- `rpcHTTPEndpoint` -- HTTP URL for RPC
- `serverSideCookiesState` -- async fetch of cookies from server
- `settingsState` -- composite read-only atom aggregating all settings

**Download atoms** (`atoms/downloads.ts`):
- `downloadsState` -- `Option<RPCResult[]>`, the core download list. `None` while loading.
- `loadingDownloadsState` -- derived, `true` when downloads is `None`
- `activeDownloadsState` -- derived, unwraps Option to empty array

**RPC atoms** (`atoms/rpc.ts`):
- `rpcClientState` -- creates RPCClient instance from endpoint atoms
- `rpcPollingTimeState` -- polling interval, persisted, default 1000ms

**UI atoms** (`atoms/ui.ts`):
- `loadingAtom` -- boolean, controls loading backdrop on Home
- `totalDownloadSpeedState` -- derived, sum of all active download speeds

**Toast atoms** (`atoms/toast.ts`):
- `toastListState` -- array of Toast objects `{open, message, severity, autoClose, createdAt}`

**Template atoms** (`atoms/downloadTemplate.ts`):
- `cookiesTemplateState` -- derived async, returns `'--cookies=cookies.txt'` if server has cookies
- `customArgsState` -- persisted, custom CLI args for downloads
- `filenameTemplateState` -- persisted, last filename template used
- `savedTemplatesState` -- async fetch of custom templates from server

**Status atoms** (`atoms/status.ts`):
- `connectedState` -- boolean, WebSocket connection status
- `freeSpaceBytesState` -- async, free disk space from RPC
- `availableDownloadPathsState` -- async, directory tree from RPC
- `ytdlpRpcVersionState` -- async, version info from HTTP API

### State Flow
1. `SocketSubscriber` opens WebSocket via `RPCClient.socket$`
2. On first message: sets `connectedState` to true, shows connection toast
3. Polls `Service.Running` at `rpcPollingTime` interval via WebSocket
4. Each response updates `downloadsState` with sorted `RPCResult[]`
5. On WebSocket error: shows error toast, navigates to `/error`

---

## 5. Error Handling UX

### WebSocket Connection Failure
- `SocketSubscriber` catches WebSocket errors
- Shows toast: "Error while connecting to RPC server ([address])"
- Navigates to `/error` route
- ErrorBoundary page shows: error icon, "An error occurred :\", "Check your settings!", buttons to Settings and Login
- Typo in error page: "authentification" (should be "authentication")

### Route-Level Error Boundaries
- Only `/`, `/archive`, `/filebrowser`, `/subscriptions` have `errorElement`
- `/settings`, `/log`, `/monitor`, `/twitch`, `/login` have NO error boundaries
- If those routes throw during render, the user gets an unhandled crash

### HTTP Fetch Errors
- `ffetch` wraps fetch in `TaskEither` -- errors become Left values with string message
- Most components pipe errors to `pushMessage(error, 'error')` toast
- Filebrowser: on fetch error, redirects to `/login` (assumes auth failure)

### Toast System
- Toasts stack from bottom with offset (`marginBottom: index * 6.5`)
- Auto-close after 2 seconds (`deletePredicate` checks `Date.now() - createdAt < 2000`)
- Cleanup interval removes closed toasts after ~2005ms
- No manual dismiss option (no close button on toasts)
- Toast duration is very short (2 seconds) -- easy to miss error messages

### Missing Error Handling
- No error state for failed format fetching beyond loading spinner ending
- No retry mechanism for failed downloads
- No indication when a download errors out other than status chip changing to "Error"
- No way to view error details for failed downloads
- `DownloadDialog` `urlInputRef.current!` uses non-null assertion -- will throw if ref is null

---

## 6. Configuration / Settings

### Server Connection
- **Server address**: text field with `ws://` prefix adornment. Validates IP addresses and domain names. Debounced 500ms. Shows toast "Needs a page reload to take effect"
- **Port**: number field, disabled when reverse proxy mode is on. Validates <= 65535
- **App title**: text field, sets browser tab title and AppBar heading
- **RPC polling time**: slider with discrete stops at 100/250/500/750/1000/2000 ms. Lower = more CPU
- **Reverse proxy**: checkbox + URL base text field for subdirectory support. Auto-detected when port is empty.

### Appearance
- **Language**: dropdown of 15 languages (sorted alphabetically)
- **Theme**: dropdown with Light/Dark/System. Also toggleable from sidebar button (cycles through all three)
- **Accent**: dropdown with Default (blue) / Red

### Download Behavior
- **Format selection**: toggle. When enabled, download dialog shows format picker instead of immediate download
- **Path overriding**: toggle. Enables autocomplete dropdown of server directories in download dialog
- **Filename overriding**: toggle. Shows custom filename text field
- **Auto file extension**: toggle (only active when filename override is on). Adds extension dropdown (Auto/.mp4/.mkv)
- **Custom args**: toggle. Shows free-text yt-dlp arguments field in download dialog

### Cookies
- Netscape cookie format text field with client-side validation
- Validates: 7 tab-separated fields, domain, subdomain flag, path, secure flag, expiration, name, value
- Validation errors shown per-line in toasts
- "Delete Cookies" button
- "Reload the page to apply changes" toast after save/delete

### yt-dlp Binary
- "Update yt-dlp binary" button with loading spinner
- Calls `Service.UpdateExecutable` RPC method

### What's NOT Configurable
- Download concurrency limits
- Default output format/quality
- Notification preferences
- Auto-start behavior
- Retention policies for completed downloads
- The `latestCliArgumentsState` atom (`--no-mtime` default) is defined but never exposed to the user or used in the download flow

---

## 7. Internationalization

### Supported Languages (15)
Catalan, Chinese, English, French, German, Hungarian, Italian, Japanese, Korean, Polish, Portuguese (BR), Russian, Spanish, Swedish, Ukrainian

### How It Works
- `i18n.yaml` maps language names to YAML translation files in `assets/i18n/`
- `Translator` singleton class loads translations asynchronously via dynamic import
- `useI18n()` hook returns the translator instance
- Fallback: English (`en_US.yaml`) when key is missing. If that also fails: literal string `'caption not defined'`
- Language change requires a `forceUpdate()` hack with `setTimeout(100ms)` because the translator is not reactive

### Translation Completeness
- English: 85 keys (reference)
- German: missing `twitchIntegrationInfo`, `clearCompletedButton` (newer keys not added)
- Many hardcoded English strings throughout the codebase that bypass i18n:
  - "Reverse Proxy" section header
  - "Appearance" section header
  - "Cookies" section header
  - "System" theme option
  - "Twitch" sidebar label
  - "Download" dialog title
  - "Livestream monitor" dialog title
  - "Page size" label in Archive
  - All table headers in Livestream view (Status, Time to live, Starts on, Actions)
  - "Connecting...", "Connected!" in LogTerminal
  - "Are you sure?", "You're deleting:", "Cancel", "Ok" in Filebrowser delete dialog
  - "Download", "Delete" in Filebrowser context menu
  - "Empty Archive" text
  - "Best quality", "Video data", "Audio data", "Download", "Clear" in FormatsGrid
  - "Completed" status in DownloadCard
  - All Chip labels in Livestream status
  - "Stop" button in Livestream table
  - ErrorBoundary text ("An error occurred", "Check your settings!", "Or login if authentification is enabled", "Goto Settings", "login")
  - Version chip labels ("UI v3.2.5", "RPC v...", "yt-dlp v...")
  - "Added template", "Updated template", "Deleted template" toasts
  - "No valid cookies", "Saved X Netscape cookies", "Deleted cookies" toasts
  - Login page labels ("Username", "Password", "Submit", "or use your authentication provider", "Login with OpenID")

### i18n Architecture Problems
- Translator is a class singleton, not reactive state. Language changes require manual force-updates.
- `CookiesTextField` calls `useI18n()` at module scope (outside component) -- will break SSR and violates hooks rules. It appears to work only because it's the singleton accessor, not actually a hook call at module level, but it's confusing.
- No RTL support for Arabic/Hebrew (not offered, but the architecture doesn't support it)
- No pluralization support
- No date/number formatting localization (uses `toLocaleString()` which follows browser locale, not app language setting)

---

## 8. Real-time Updates

### WebSocket (Primary)
- `RPCClient` creates an RxJS `WebSocketSubject` connecting to `/rpc/ws`
- `SocketSubscriber` subscribes to `client.socket$` observable
- Polls `Service.Running` via WebSocket send at configurable interval (default 1000ms)
- Server responds with current download list, which updates `downloadsState` atom
- Token passed as query parameter on WebSocket URL

### Server-Sent Events (Logs)
- `LogTerminal` creates an `EventSource` connecting to `/log/sse?token=...`
- Listens for `'log'` events, parses JSON, appends to 500-line buffer
- Auto-scrolls to bottom
- Shows "Connecting..." / "Connected!" status
- Dev mode comment: "in dev mode it breaks sse"

### HTTP Polling (Livestreams)
- Livestream view uses `rxjs.interval(rpcPollingRate)` with `useSubscription`
- Each tick calls `client.progressLivestream()` via HTTP POST
- Updates local `progress` state

### RPC HTTP (Downloads, Actions)
- Most write operations (download, kill, clear, formats, etc.) use `sendHTTP()` -- standard POST to `/rpc/http`
- `Service.Running` (read) uses WebSocket `send()` -- the only WebSocket-sent method
- All other reads (subscriptions, archive, filebrowser, version, cookies, templates) use standard REST endpoints via `ffetch`

### Update Cadence
- Download progress: updates at polling rate (100-2000ms, default 1000ms)
- No optimistic UI updates -- there's a TODO comment: "handle optimistic UI update"
- After starting a download, `loadingAtom` is set to true until next poll response arrives

---

## 9. Accessibility

### What Exists
- `aria-label="open drawer"` on hamburger menu button
- `aria-label="close"` on dialog close buttons
- `aria-label="upload file"` on file upload button
- `aria-label="rpc polling time"` on slider
- `ariaLabel` prop on SpeedDial components
- MUI components provide baseline ARIA attributes (buttons, inputs, selects, dialogs)
- `getAriaValueText` on polling time slider

### What's Missing
- No skip-to-content link
- No focus management after route changes
- No `aria-live` regions for dynamic content updates (download progress, toasts)
- Sidebar navigation links have no `aria-current` for active route
- No keyboard shortcuts
- SpeedDial actions lack `tooltipOpen` on most instances (tooltips only on hover, not keyboard focus)
- Download cards use `CardActionArea` with click-to-copy behavior -- no visual indication this is a clickable copy action
- Filebrowser right-click context menu is mouse-only (no keyboard equivalent)
- Color-coded log entries (red for ERROR, orange for WARN) have no text alternative
- Toast notifications auto-close in 2 seconds with no way to pause or extend -- screen reader users may miss them entirely
- No focus trap in the custom context menu (Filebrowser `IconMenu`)
- Table views have no row selection indicators for screen readers
- Resolution badges are icon-only (8K, 4K, HD, SD) with no text labels or `aria-label`
- The theme toggle in sidebar has no visual or announced indication of current theme state

---

## 10. Known UX Problems

### Critical Navigation Mislabeling
The sidebar has a severe labeling problem. Three different items use the same `i18n.t('archiveButtonLabel')` translation key ("Archive"):
1. **Filebrowser** (`/filebrowser`) -- labeled "Archive" with a CloudDownload icon
2. **Livestream Monitor** (`/monitor`) -- labeled "Archive" with a LiveTv icon
3. The actual **Archive** route (`/archive`) is **commented out** in the sidebar

A user seeing two items labeled "Archive" with different icons has no way to know what each does without clicking.

### Commented-Out Archive Route
The Archive view (`/archive`) still exists and is routable, but the sidebar link is commented out. The route still works if navigated to directly. The Filebrowser view has replaced it in the navigation but inherited the "Archive" label. This creates confusion about what "Archive" means.

### Inconsistent Dialog Patterns
- All action dialogs (Download, Subscriptions, Livestream, Twitch, Templates) are **full-screen dialogs** that slide up. This is heavy UX for simple forms -- entering a single URL takes over the entire screen.
- The Twitch dialog title says "Subscriptions" (`i18n.t('subscriptionsButtonLabel')`) instead of "Twitch"
- The Livestream SpeedDial tooltip says "New download" (`i18n.t('newDownloadButton')`) instead of "New livestream" or "Monitor livestream"

### Twitch View Reuses Wrong Components
- `TwitchView` uses `SubscriptionsSpeedDial` (says "New subscription") and `NoSubscriptions` empty state (says "No subscriptions"). Should say "No Twitch channels" and "Add channel" or similar.

### Token Exposure in URLs
- Authentication tokens are passed as query parameters in URLs for file viewing, downloading, and SSE:
  - `/filebrowser/v/{encoded}?token=...`
  - `/filebrowser/d/{encoded}?token=...`
  - `/log/sse?token=...`
- These URLs are opened via `window.open()`, meaning tokens appear in browser history, server logs, and potentially referrer headers.

### Missing Active Route Indicator
- No visual indication in the sidebar of which page you're currently on. All nav items look identical regardless of current route.

### Settings Page is One Giant Component
- Developer acknowledges this: `// NEED ABSOLUTELY TO BE SPLIT IN MULTIPLE COMPONENTS`
- All settings on one scrollable page with no sections/tabs/anchoring
- Uses `defaultValue` on TextFields, meaning if the underlying atom changes (e.g., from another tab), the displayed value goes stale
- Uses RxJS Subjects for debouncing server address/port changes -- unnecessarily complex for simple form debouncing

### Inconsistent Empty States
- Home: "No active downloads" with large icon
- Archive: "Empty Archive" (hardcoded English, ignores i18n)
- Subscriptions: "No subscriptions"
- Livestream: "No livestreams monitored"
- Twitch: Reuses "No subscriptions" (wrong)
- Filebrowser: "No Files Found" (inline text, no icon/illustration)

### Download Card Copy-on-Click
- Clicking the entire card area copies the source URL to clipboard. This is undiscoverable -- no tooltip, no visual hint. The only feedback is a brief toast.

### Format Selection Grid
- Format buttons show codec/resolution/size info but with inconsistent formatting
- "Best quality" button disables after selection with no visual "selected" state beyond disabled styling
- No way to go back to URL entry after viewing formats (must close entire dialog and reopen)
- "Download" button at bottom is easy to miss below a potentially long list of format options

### 2-Second Toast Duration
- All toasts auto-close in 2 seconds with no close button and no persistence
- Error messages disappear before users can read them
- Multiple rapid toasts stack but still auto-close on the same timer

### Filebrowser Custom Context Menu
- Positioned absolutely based on mouse click coordinates
- Not accessible via keyboard
- Doesn't handle edge cases (clicking near screen edge could render off-screen)
- Dismissed on any click anywhere (including the container), not via Escape key

### Pagination Inconsistencies
- Archive: uses MUI `Pagination` component (page numbers)
- Subscriptions: uses MUI `TablePagination` (rows per page + arrow nav, `count={-1}` meaning "unknown total")
- Default page sizes differ: Archive=25, Subscriptions=9

### RPC Client Architecture Issues
- `download()` method silently strips `?list` from URLs for single-video downloads: `url.split('?list').at(0)!`
- This means a URL like `https://youtube.com/watch?v=abc?list=xyz` works, but the stripping logic is naive and could break valid URLs with `?list` in other positions
- The `-o` argument parsing in `download()` is fragile regex-based string manipulation

### Login Flow
- Login page always shows both username/password fields AND "Login with OpenID" button
- No way to know which auth method is configured without trying
- `console.log(token)` left in production code after successful login
- On successful login: navigates to `/` then calls `window.location.reload()` -- full page reload is jarring

### EmptyArchive Shows Wrong Condition
- `EmptyArchive` component checks `activeDownloads.length !== 0` and returns null. This means it hides the empty state when there are active downloads on the HOME page, but EmptyArchive is used on the Archive page where this condition is irrelevant. Likely a copy-paste from Splash component.

### Hardcoded Version String
- `VersionIndicator` has `UI v3.2.5` hardcoded in the component. This will go stale with every release.

### CSS Issues
- Footer toolbar has `marginRight: 'px'` (missing value) in inline style -- this is a no-op CSS property
- Filebrowser SpeedDial uses `position: 'absolute'` with `bottom: 64` -- this positions relative to the nearest positioned ancestor, not the viewport, which could place the FAB incorrectly depending on scroll position

### CustomArgsTextField Resets on Mount
- `useEffect(() => { setCustomArgs('') }, [])` in CustomArgsTextField clears the persisted custom args every time the download dialog opens. This means saved custom args are lost each time.

### latestCliArgumentsState Atom is Orphaned
- `latestCliArgumentsState` in settings holds `'--no-mtime'` as default CLI args but is never read by any component. The download flow uses `customArgsState` from `downloadTemplate.ts` instead. This setting is stored but has zero effect.

---

## Summary Assessment

The application provides a functional web UI for yt-dlp with a reasonable feature set: video/playlist downloading, format selection, livestream monitoring, subscriptions, file browsing, and a log viewer. The MUI component library gives it a clean material design look.

The core download workflow works but has rough edges. The most damaging UX problems are:

1. **Three sidebar items with the same label** -- makes navigation a guessing game
2. **Pervasive i18n gaps** -- roughly 40% of user-visible strings are hardcoded English
3. **Full-screen dialogs for simple forms** -- heavy and disorienting for entering a URL
4. **2-second auto-closing toasts for errors** -- users cannot read error messages
5. **No active route indicator** -- users don't know where they are
6. **Reused components with wrong labels** (Twitch using "Subscriptions" text everywhere)

The codebase mixes paradigms (RxJS, fp-ts, Jotai, standard React hooks) in ways that increase cognitive load for maintainers without clear benefit. The fp-ts TaskEither pattern is used consistently for HTTP calls but adds ceremony. The RxJS usage in Settings and CookiesTextField for debouncing is over-engineered.

Accessibility is minimal -- the app relies almost entirely on MUI's built-in ARIA support with no custom accessibility work.
