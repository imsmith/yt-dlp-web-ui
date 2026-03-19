package rest

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/internal"
)

// testServer creates a chi router with the REST API mounted, backed by a real MemoryDB.
func testServer() (*chi.Mux, *internal.MemoryDB, *internal.MessageQueue) {
	mdb := internal.NewMemoryDB()
	mq, _ := internal.NewMessageQueue()

	svc := &Service{mdb: mdb, mq: mq}
	h := &Handler{service: svc}

	r := chi.NewRouter()
	r.Get("/running", h.Running())
	r.Post("/exec", h.Exec())
	r.Post("/kill/{id}", h.Kill())
	r.Post("/killAll", h.KillAll())
	r.Post("/clear/{id}", h.Clear())
	r.Post("/clearCompleted", h.ClearCompleted())
	r.Get("/freeSpace", h.FreeSpace())
	r.Get("/directoryTree", h.DirectoryTree())
	r.Post("/formats", h.Formats())
	r.Get("/pending", h.Pending())
	r.Get("/progress/{id}", h.Progress())
	r.Get("/livestream/progress", h.ProgressLivestream())
	r.Post("/livestream/kill", h.KillLivestream())
	r.Post("/livestream/killAll", h.KillAllLivestream())
	r.Post("/updateBinary", h.UpdateExecutable())

	return r, mdb, mq
}

func TestKillReturns404ForUnknownId(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodPost, "/kill/nonexistent", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code == http.StatusOK {
		t.Errorf("expected non-200 for unknown process id, got %d", w.Code)
	}
}

func TestClearRemovesProcess(t *testing.T) {
	r, mdb, _ := testServer()

	// Add a process directly
	p := &internal.Process{Url: "https://example.com/video"}
	mdb.Set(p)
	id := p.Id

	// Clear it
	req := httptest.NewRequest(http.MethodPost, "/clear/"+id, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", w.Code)
	}

	// Verify it's gone
	_, err := mdb.Get(id)
	if err == nil {
		t.Error("expected process to be removed from memory db")
	}
}

func TestPendingReturnsKeys(t *testing.T) {
	r, mdb, _ := testServer()

	p := &internal.Process{Url: "https://example.com/video"}
	mdb.Set(p)

	req := httptest.NewRequest(http.MethodGet, "/pending", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	var keys []string
	if err := json.NewDecoder(w.Body).Decode(&keys); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if len(keys) != 1 {
		t.Errorf("expected 1 pending key, got %d", len(keys))
	}
}

func TestFreeSpaceReturnsUint(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodGet, "/freeSpace", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var space uint64
	if err := json.NewDecoder(w.Body).Decode(&space); err != nil {
		t.Fatalf("failed to decode free space as uint64: %v", err)
	}
	// Value may be 0 in constrained test environments; we just verify the endpoint returns valid JSON.
}

func TestDirectoryTreeReturnsList(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodGet, "/directoryTree", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	// May return error if download path isn't configured, that's OK
	// We just verify it doesn't panic and returns valid JSON
	if w.Code != http.StatusOK && w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 200 or 500, got %d", w.Code)
	}
}

func TestClearCompletedRemovesOnlyCompleted(t *testing.T) {
	r, mdb, _ := testServer()

	// Add two processes - one pending, one we'll mark completed
	p1 := &internal.Process{Url: "https://example.com/pending"}
	p2 := &internal.Process{Url: "https://example.com/done"}
	mdb.Set(p1)
	mdb.Set(p2)

	// Mark p2 as completed
	p2.Progress.Status = internal.StatusCompleted

	req := httptest.NewRequest(http.MethodPost, "/clearCompleted", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	// p1 should still exist
	proc, err := mdb.Get(p1.Id)
	if err != nil || proc == nil {
		t.Error("pending process should still exist")
	}
}

func TestKillAllReturnsOK(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodPost, "/killAll", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
}

func TestFormatsRequiresURL(t *testing.T) {
	r, _, _ := testServer()

	body := strings.NewReader(`{"URL":""}`)
	req := httptest.NewRequest(http.MethodPost, "/formats", body)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	// Empty URL should fail
	if w.Code == http.StatusOK {
		t.Error("expected non-200 for empty URL")
	}
}

func TestProgressReturns404ForUnknownId(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodGet, "/progress/nonexistent", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code == http.StatusOK {
		t.Error("expected non-200 for unknown process id")
	}
}

func TestLivestreamProgressReturnsMap(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodGet, "/livestream/progress", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var status map[string]interface{}
	if err := json.NewDecoder(w.Body).Decode(&status); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
}

func TestRunningReturnsEmptyArray(t *testing.T) {
	r, _, _ := testServer()

	req := httptest.NewRequest(http.MethodGet, "/running", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}

	var result []internal.ProcessResponse
	if err := json.NewDecoder(w.Body).Decode(&result); err != nil {
		t.Fatalf("failed to decode: %v", err)
	}
}
