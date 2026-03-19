package rest

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"os"
	"os/exec"
	"time"

	"github.com/google/uuid"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/formats"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/internal"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/internal/livestream"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/sys"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/updater"
)

type Service struct {
	mdb *internal.MemoryDB
	db  *sql.DB
	mq  *internal.MessageQueue
	lm  *livestream.Monitor
}

func (s *Service) Exec(req internal.DownloadRequest) (string, error) {
	p := &internal.Process{
		Url:    req.URL,
		Params: req.Params,
		Output: internal.DownloadOutput{
			Path:     req.Path,
			Filename: req.Rename,
		},
	}

	id := s.mdb.Set(p)
	s.mq.Publish(p)

	return id, nil
}

func (s *Service) ExecPlaylist(req internal.DownloadRequest) error {
	return internal.PlaylistDetect(req, s.mq, s.mdb)
}

func (s *Service) ExecLivestream(req internal.DownloadRequest) {
	s.lm.Add(req.URL)
}

func (s *Service) Running(ctx context.Context) (*[]internal.ProcessResponse, error) {
	select {
	case <-ctx.Done():
		return nil, context.Canceled
	default:
		return s.mdb.All(), nil
	}
}

func (s *Service) GetCookies(ctx context.Context) ([]byte, error) {
	fd, err := os.Open("cookies.txt")
	if err != nil {
		return nil, err
	}

	defer fd.Close()

	cookies, err := io.ReadAll(fd)
	if err != nil {
		return nil, err
	}

	return cookies, nil
}

func (s *Service) SetCookies(ctx context.Context, cookies string) error {
	fd, err := os.Create("cookies.txt")
	if err != nil {
		return err
	}

	defer fd.Close()
	fd.WriteString(cookies)

	return nil
}

func (s *Service) SaveTemplate(ctx context.Context, template *internal.CustomTemplate) error {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}

	defer conn.Close()

	_, err = conn.ExecContext(
		ctx,
		"INSERT INTO templates (id, name, content) VALUES (?, ?, ?)",
		uuid.NewString(),
		template.Name,
		template.Content,
	)

	return err
}

func (s *Service) GetTemplates(ctx context.Context) (*[]internal.CustomTemplate, error) {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return nil, err
	}

	defer conn.Close()

	rows, err := conn.QueryContext(ctx, "SELECT * FROM templates")
	if err != nil {
		return nil, err
	}

	defer rows.Close()

	templates := make([]internal.CustomTemplate, 0)

	for rows.Next() {
		t := internal.CustomTemplate{}

		err := rows.Scan(&t.Id, &t.Name, &t.Content)
		if err != nil {
			return nil, err
		}

		templates = append(templates, t)
	}

	return &templates, nil
}

func (s *Service) UpdateTemplate(ctx context.Context, t *internal.CustomTemplate) (*internal.CustomTemplate, error) {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return nil, err
	}

	defer conn.Close()

	_, err = conn.ExecContext(ctx, "UPDATE templates SET name = ?, content = ? WHERE id = ?", t.Name, t.Content, t.Id)
	if err != nil {
		return nil, err
	}

	return t, nil
}

func (s *Service) DeleteTemplate(ctx context.Context, id string) error {
	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}

	defer conn.Close()

	_, err = conn.ExecContext(ctx, "DELETE FROM templates WHERE id = ?", id)

	return err
}

func (s *Service) Retry(id string) (string, error) {
	proc, err := s.mdb.Get(id)
	if err != nil {
		return "", err
	}
	if proc == nil {
		return "", errors.New("process not found")
	}

	// Remove the old process
	s.mdb.Delete(id)

	// Create a new process with the same parameters
	p := &internal.Process{
		Url:    proc.Url,
		Params: proc.Params,
		Output: proc.Output,
	}

	newId := s.mdb.Set(p)
	s.mq.Publish(p)

	return newId, nil
}

func (s *Service) Kill(id string) error {
	proc, err := s.mdb.Get(id)
	if err != nil {
		return err
	}
	if proc == nil {
		return errors.New("process not found")
	}
	if err := proc.Kill(); err != nil {
		return err
	}
	s.mdb.Delete(proc.Id)
	return nil
}

func (s *Service) KillAll() error {
	keys := s.mdb.Keys()
	for _, key := range *keys {
		proc, err := s.mdb.Get(key)
		if err != nil {
			continue
		}
		if proc == nil {
			s.mdb.Delete(key)
			continue
		}
		proc.Kill()
		s.mdb.Delete(proc.Id)
	}
	return nil
}

func (s *Service) Clear(id string) {
	s.mdb.Delete(id)
}

func (s *Service) ClearCompleted() error {
	keys := s.mdb.Keys()
	for _, key := range *keys {
		proc, err := s.mdb.Get(key)
		if err != nil {
			return err
		}
		if proc.Progress.Status == internal.StatusCompleted {
			proc.Kill()
			s.mdb.Delete(proc.Id)
		}
	}
	return nil
}

func (s *Service) Pending() *[]string {
	return s.mdb.Keys()
}

func (s *Service) Progress(id string) (*internal.DownloadProgress, error) {
	proc, err := s.mdb.Get(id)
	if err != nil {
		return nil, err
	}
	return &proc.Progress, nil
}

func (s *Service) FreeSpace() (uint64, error) {
	return sys.FreeSpace()
}

func (s *Service) DirectoryTree() (*[]string, error) {
	return sys.DirectoryTree()
}

func (s *Service) Formats(url string) (*formats.Metadata, error) {
	if url == "" {
		return nil, errors.New("URL is required")
	}
	metadata, err := formats.ParseURL(url)
	if err != nil && metadata == nil {
		return nil, err
	}
	return metadata, nil
}

func (s *Service) ProgressLivestream() livestream.LiveStreamStatus {
	if s.lm == nil {
		return make(livestream.LiveStreamStatus)
	}
	return s.lm.Status()
}

func (s *Service) KillLivestream(url string) error {
	if s.lm == nil {
		return errors.New("livestream monitor not available")
	}
	return s.lm.Remove(url)
}

func (s *Service) KillAllLivestream() error {
	if s.lm == nil {
		return errors.New("livestream monitor not available")
	}
	return s.lm.RemoveAll()
}

func (s *Service) UpdateExecutable() error {
	return updater.UpdateExecutable()
}

// Version can be overridden at build time via -ldflags "-X ...rest.Version=x.y.z"
var Version = "3.2.6"

func (s *Service) GetVersion(ctx context.Context) (string, string, error) {

	result := make(chan string, 1)

	ctx, cancel := context.WithTimeout(ctx, time.Second*10)
	defer cancel()

	cmd := exec.CommandContext(ctx, config.Instance().DownloaderPath, "--version")
	go func() {
		stdout, _ := cmd.Output()
		result <- string(stdout)
	}()

	select {
	case <-ctx.Done():
		return Version, "", errors.New("requesting yt-dlp version took too long")
	case res := <-result:
		return Version, res, nil
	}
}
