package internal

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"

	"github.com/google/uuid"
)

var memDbEvents = make(chan *Process)

// In-Memory Thread-Safe Key-Value Storage with SQLite persistence
type MemoryDB struct {
	table     map[string]*Process
	mu        sync.RWMutex
	observers map[chan []ProcessResponse]struct{}
	obsMu     sync.Mutex
	db        *sql.DB
}

func NewMemoryDB() *MemoryDB {
	return &MemoryDB{
		table:     make(map[string]*Process),
		observers: make(map[chan []ProcessResponse]struct{}),
	}
}

// SetDB sets the SQLite database for persistence. Must be called before Persist/Restore.
func (m *MemoryDB) SetDB(db *sql.DB) {
	m.db = db
}

// Get a process pointer given its id
func (m *MemoryDB) Get(id string) (*Process, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	entry, ok := m.table[id]
	if !ok {
		return nil, errors.New("no process found for the given key")
	}

	return entry, nil
}

// Store a pointer of a process and return its id
func (m *MemoryDB) Set(process *Process) string {
	id := uuid.NewString()

	m.mu.Lock()
	process.Id = id
	m.table[id] = process
	m.mu.Unlock()

	m.Notify()
	return id
}

// Removes a process progress, given the process id
func (m *MemoryDB) Delete(id string) {
	m.mu.Lock()
	delete(m.table, id)
	m.mu.Unlock()

	m.Notify()
}

func (m *MemoryDB) Keys() *[]string {
	var running []string

	m.mu.RLock()
	defer m.mu.RUnlock()

	for id := range m.table {
		running = append(running, id)
	}

	return &running
}

// Returns a slice of all currently stored processes progess
func (m *MemoryDB) All() *[]ProcessResponse {
	running := []ProcessResponse{}

	m.mu.RLock()
	for k, v := range m.table {
		running = append(running, ProcessResponse{
			Id:       k,
			Info:     v.Info,
			Progress: v.Progress,
			Output:   v.Output,
			Params:   v.Params,
		})
	}
	m.mu.RUnlock()

	return &running
}

// Persist the database to SQLite.
// Each process is stored as a JSON blob keyed by its ID.
func (m *MemoryDB) Persist() error {
	if m.db == nil {
		return errors.New("no database configured for persistence")
	}

	running := m.All()

	ctx := context.Background()
	tx, err := m.db.BeginTx(ctx, nil)
	if err != nil {
		return errors.Join(errors.New("failed to begin persist transaction"), err)
	}
	defer tx.Rollback()

	// Clear old session data and insert current state
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions"); err != nil {
		return err
	}

	stmt, err := tx.PrepareContext(ctx, "INSERT INTO sessions (id, data) VALUES (?, ?)")
	if err != nil {
		return err
	}
	defer stmt.Close()

	for _, proc := range *running {
		data, err := json.Marshal(proc)
		if err != nil {
			slog.Warn("failed to marshal process for persist", slog.String("id", proc.Id), slog.Any("err", err))
			continue
		}
		if _, err := stmt.ExecContext(ctx, proc.Id, string(data)); err != nil {
			slog.Warn("failed to persist process", slog.String("id", proc.Id), slog.Any("err", err))
			continue
		}
	}

	return tx.Commit()
}

// Restore a persisted state from SQLite
func (m *MemoryDB) Restore(mq *MessageQueue) {
	if m.db == nil {
		slog.Warn("no database configured, skipping session restore")
		return
	}

	ctx := context.Background()
	rows, err := m.db.QueryContext(ctx, "SELECT id, data FROM sessions")
	if err != nil {
		slog.Warn("failed to query sessions for restore", slog.Any("err", err))
		return
	}
	defer rows.Close()

	m.mu.Lock()
	defer m.mu.Unlock()

	for rows.Next() {
		var id, data string
		if err := rows.Scan(&id, &data); err != nil {
			slog.Warn("failed to scan session row", slog.Any("err", err))
			continue
		}

		var proc ProcessResponse
		if err := json.Unmarshal([]byte(data), &proc); err != nil {
			slog.Warn("failed to unmarshal session data", slog.String("id", id), slog.Any("err", err))
			continue
		}

		restored := &Process{
			Id:       proc.Id,
			Url:      proc.Info.URL,
			Info:     proc.Info,
			Progress: proc.Progress,
			Output:   proc.Output,
			Params:   proc.Params,
		}

		m.table[proc.Id] = restored

		if restored.Progress.Status != StatusCompleted {
			mq.Publish(restored)
		}
	}
}

// Observe returns a channel that receives the full process list on every state change.
// Call Unobserve to clean up when done.
func (m *MemoryDB) Observe() chan []ProcessResponse {
	ch := make(chan []ProcessResponse, 8)
	m.obsMu.Lock()
	m.observers[ch] = struct{}{}
	m.obsMu.Unlock()
	return ch
}

// Unobserve removes and closes an observer channel.
func (m *MemoryDB) Unobserve(ch chan []ProcessResponse) {
	m.obsMu.Lock()
	delete(m.observers, ch)
	m.obsMu.Unlock()
	close(ch)
}

// Notify sends the current state to all observers. Non-blocking: drops if observer is full.
func (m *MemoryDB) Notify() {
	all := m.All()
	m.obsMu.Lock()
	defer m.obsMu.Unlock()
	for ch := range m.observers {
		select {
		case ch <- *all:
		default:
			// observer is slow, drop this update
		}
	}
}

func (m *MemoryDB) EventListener() {
	for p := range memDbEvents {
		if p.AutoRemove {
			slog.Info("compacting MemoryDB", slog.String("id", p.Id))
			m.Delete(p.Id)
		}
	}
}
