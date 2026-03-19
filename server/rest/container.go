package rest

import (
	"github.com/go-chi/chi/v5"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	middlewares "github.com/marcopiovanello/yt-dlp-web-ui/v3/server/middleware"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/openid"
)

func Container(args *ContainerArgs) *Handler {
	var (
		service = ProvideService(args)
		handler = ProvideHandler(service)
	)
	return handler
}

func ApplyRouter(args *ContainerArgs) func(chi.Router) {
	h := Container(args)

	return func(r chi.Router) {
		if config.Instance().RequireAuth {
			r.Use(middlewares.Authenticated)
		}
		if config.Instance().UseOpenId {
			r.Use(openid.Middleware)
		}
		// Server-Sent Events (real-time download state)
		r.Get("/events", h.Events())

		// Downloads
		r.Post("/exec", h.Exec())
		r.Post("/execPlaylist", h.ExecPlaylist())
		r.Get("/running", h.Running())
		r.Get("/pending", h.Pending())
		r.Get("/progress/{id}", h.Progress())
		r.Post("/retry/{id}", h.Retry())
		r.Post("/kill/{id}", h.Kill())
		r.Post("/killAll", h.KillAll())
		r.Post("/clear/{id}", h.Clear())
		r.Post("/clearCompleted", h.ClearCompleted())
		r.Post("/formats", h.Formats())

		// Livestreams
		r.Post("/execLivestream", h.ExecLivestream())
		r.Get("/livestream/progress", h.ProgressLivestream())
		r.Post("/livestream/kill", h.KillLivestream())
		r.Post("/livestream/killAll", h.KillAllLivestream())

		// System
		r.Get("/freeSpace", h.FreeSpace())
		r.Get("/directoryTree", h.DirectoryTree())
		r.Post("/updateBinary", h.UpdateExecutable())
		r.Get("/version", h.GetVersion())

		// Cookies
		r.Get("/cookies", h.GetCookies())
		r.Post("/cookies", h.SetCookies())
		r.Delete("/cookies", h.DeleteCookies())

		// Templates
		r.Post("/template", h.AddTemplate())
		r.Patch("/template", h.UpdateTemplate())
		r.Get("/template/all", h.GetTemplates())
		r.Delete("/template/{id}", h.DeleteTemplate())
	}
}
