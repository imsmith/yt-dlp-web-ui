package internal

import (
	"database/sql"
	"testing"

	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/common"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	_ "modernc.org/sqlite"
)

func setupTestDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS sessions (
		id CHAR(36) PRIMARY KEY,
		data TEXT NOT NULL
	)`)
	if err != nil {
		t.Fatal(err)
	}
	return db
}

func TestPersistAndRestore(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	// Create a MemoryDB, add a process, persist
	mdb := NewMemoryDB()
	mdb.SetDB(db)

	p := &Process{
		Url:    "https://example.com/video",
		Params: []string{"--no-mtime"},
		Info: common.DownloadInfo{
			URL:   "https://example.com/video",
			Title: "Test Video",
		},
	}
	mdb.Set(p)
	id := p.Id

	if err := mdb.Persist(); err != nil {
		t.Fatalf("persist failed: %v", err)
	}

	// Create a fresh MemoryDB, restore from same DB
	mdb2 := NewMemoryDB()
	mdb2.SetDB(db)

	// Need a MessageQueue for Restore (it re-publishes incomplete downloads)
	config.Instance().QueueSize = 1
	mq, err := NewMessageQueue()
	if err != nil {
		t.Fatal(err)
	}
	mq.SetupConsumers()

	mdb2.Restore(mq)

	// Verify the process was restored
	proc, err := mdb2.Get(id)
	if err != nil {
		t.Fatalf("restored process not found: %v", err)
	}
	if proc.Url != "https://example.com/video" {
		t.Errorf("expected URL https://example.com/video, got %s", proc.Url)
	}
	if len(proc.Params) != 1 || proc.Params[0] != "--no-mtime" {
		t.Errorf("expected params [--no-mtime], got %v", proc.Params)
	}
}

func TestPersistClearsOldData(t *testing.T) {
	db := setupTestDB(t)
	defer db.Close()

	mdb := NewMemoryDB()
	mdb.SetDB(db)

	// Add and persist a process
	p := &Process{Url: "https://example.com/old"}
	mdb.Set(p)
	mdb.Persist()

	// Delete it and persist again
	mdb.Delete(p.Id)
	mdb.Persist()

	// Verify the sessions table is empty
	var count int
	db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&count)
	if count != 0 {
		t.Errorf("expected 0 rows after persist with empty DB, got %d", count)
	}
}

func TestPersistWithoutDB(t *testing.T) {
	mdb := NewMemoryDB()
	// No SetDB call
	err := mdb.Persist()
	if err == nil {
		t.Error("expected error when persisting without DB")
	}
}
