package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"os"
	"runtime"

	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/cli"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/openid"
)

var (
	host              string
	port              int
	queueSize         int
	configFile        string
	downloadPath      string
	downloaderPath    string
	sessionFilePath   string
	localDatabasePath string
	frontendPath      string

	requireAuth bool
	username    string
	password    string

	userFromEnv = os.Getenv("USERNAME")
	passFromEnv = os.Getenv("PASSWORD")

	logFile           string
	enableFileLogging bool

	//go:embed frontend/dist/index.html
	//go:embed frontend/dist/assets/*
	frontend embed.FS

	//go:embed openapi/*
	swagger embed.FS
)

func init() {
	flag.StringVar(&host, "host", "0.0.0.0", "Host where server will listen at")
	flag.IntVar(&port, "port", 3033, "Port where server will listen at")
	flag.IntVar(&queueSize, "qs", 2, "Queue size (concurrent downloads)")

	flag.StringVar(&configFile, "conf", "./config.yml", "Config file path")
	flag.StringVar(&downloadPath, "out", ".", "Where files will be saved")
	flag.StringVar(&downloaderPath, "driver", "yt-dlp", "yt-dlp executable path")
	flag.StringVar(&sessionFilePath, "session", ".", "session file path")
	flag.StringVar(&localDatabasePath, "db", "local.db", "local database path")
	flag.StringVar(&frontendPath, "web", "", "frontend web resources path")

	flag.BoolVar(&enableFileLogging, "fl", false, "enable outputting logs to a file")
	flag.StringVar(&logFile, "lf", "yt-dlp-webui.log", "set log file location")

	flag.BoolVar(&requireAuth, "auth", true, "Enable RPC authentication (enabled by default, use -auth=false to disable)")
	flag.StringVar(&username, "user", userFromEnv, "Username required for auth")
	flag.StringVar(&password, "pass", passFromEnv, "Password required for auth")

	flag.Parse()
}

func main() {
	frontend, err := fs.Sub(frontend, "frontend/dist")
	if err != nil {
		log.Fatalln(err)
	}

	if frontendPath != "" {
		frontend = os.DirFS(frontendPath)
	}

	c := config.Instance()

	// Populate config with flag defaults first, so LoadFile has a base to merge into.
	c.Host = host
	c.Port = port
	c.QueueSize = queueSize
	c.DownloadPath = downloadPath
	c.DownloaderPath = downloaderPath
	c.SessionFilePath = sessionFilePath
	c.LocalDatabasePath = localDatabasePath
	c.LogPath = logFile
	c.EnableFileLogging = enableFileLogging
	c.RequireAuth = requireAuth
	c.Username = username
	c.Password = password

	// Load YAML config file; values from the file override defaults above.
	if err := c.LoadFile(configFile); err != nil {
		log.Println(cli.BgRed, "config", cli.Reset, err)
	}

	// Explicit CLI flags take highest precedence and override YAML values.
	flag.Visit(func(f *flag.Flag) {
		switch f.Name {
		case "host":
			c.Host = host
		case "port":
			c.Port = port
		case "qs":
			c.QueueSize = queueSize
		case "out":
			c.DownloadPath = downloadPath
		case "driver":
			c.DownloaderPath = downloaderPath
		case "session":
			c.SessionFilePath = sessionFilePath
		case "db":
			c.LocalDatabasePath = localDatabasePath
		case "lf":
			c.LogPath = logFile
		case "fl":
			c.EnableFileLogging = enableFileLogging
		case "auth":
			c.RequireAuth = requireAuth
		case "user":
			c.Username = username
		case "pass":
			c.Password = password
		}
	})

	if !c.RequireAuth {
		log.Println(cli.BgRed, "WARNING", cli.Reset, "Authentication is disabled. The server is accessible without credentials.")
	}

	// limit concurrent downloads for systems with 2 or less logical cores
	if runtime.NumCPU() <= 2 {
		c.QueueSize = 1
	}

	openid.Configure()

	server.RunBlocking(&server.RunConfig{
		App:     frontend,
		Swagger: swagger,
	})
}
