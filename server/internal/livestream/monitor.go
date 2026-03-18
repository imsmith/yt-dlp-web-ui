package livestream

import (
	"encoding/gob"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"sync"

	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/internal"
)

type Monitor struct {
	db      *internal.MemoryDB     // where the just started livestream will be published
	mq      *internal.MessageQueue // where the just started livestream will be published
	streams map[string]*LiveStream // keeps track of the livestreams
	mu      sync.RWMutex           // protects the streams map
	done    chan *LiveStream        // to signal individual processes completition
}

func NewMonitor(mq *internal.MessageQueue, db *internal.MemoryDB) *Monitor {
	return &Monitor{
		mq:      mq,
		db:      db,
		streams: make(map[string]*LiveStream),
		done:    make(chan *LiveStream),
	}
}

// Detect each livestream completition, if done detach it from the monitor.
func (m *Monitor) Schedule() {
	for l := range m.done {
		m.mu.Lock()
		delete(m.streams, l.url)
		m.mu.Unlock()
	}
}

func (m *Monitor) Add(url string) {
	ls := New(url, m.done, m.mq, m.db)

	go ls.Start()

	m.mu.Lock()
	m.streams[url] = ls
	m.mu.Unlock()
}

func (m *Monitor) Remove(url string) error {
	m.mu.RLock()
	ls := m.streams[url]
	m.mu.RUnlock()

	return ls.Kill()
}

func (m *Monitor) RemoveAll() error {
	m.mu.RLock()
	streams := make([]*LiveStream, 0, len(m.streams))
	for _, v := range m.streams {
		streams = append(streams, v)
	}
	m.mu.RUnlock()

	for _, v := range streams {
		if err := v.Kill(); err != nil {
			return err
		}
	}
	return nil
}

func (m *Monitor) Status() LiveStreamStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()

	status := make(LiveStreamStatus)

	for k, v := range m.streams {
		status[k] = Status{
			Status:   v.status,
			WaitTime: v.waitTime,
			LiveDate: v.liveDate,
		}
	}

	return status
}

// Persist the monitor current state to a file.
// The file is located in the configured config directory
func (m *Monitor) Persist() error {
	fd, err := os.Create(filepath.Join(config.Instance().SessionFilePath, "livestreams.dat"))
	if err != nil {
		return err
	}

	defer fd.Close()

	slog.Debug("persisting livestream monitor state")

	m.mu.RLock()
	var toPersist []string
	for url := range maps.Keys(m.streams) {
		toPersist = append(toPersist, url)
	}
	m.mu.RUnlock()

	return gob.NewEncoder(fd).Encode(toPersist)
}

// Restore a saved state and resume the monitored livestreams
func (m *Monitor) Restore() error {
	fd, err := os.Open(filepath.Join(config.Instance().SessionFilePath, "livestreams.dat"))
	if err != nil {
		return err
	}

	defer fd.Close()

	var toRestore []string

	if err := gob.NewDecoder(fd).Decode(&toRestore); err != nil {
		return err
	}

	for _, url := range toRestore {
		m.Add(url)
	}

	slog.Debug("restored livestream monitor state")

	return nil
}
