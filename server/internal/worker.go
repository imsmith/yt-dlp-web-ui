package internal

import "log/slog"

type Worker struct {
	requests chan *Process // downloads to do
	pending  int          // downloads pending
	index    int          // index in the heap
}

func (w *Worker) Work(done chan *Worker) {
	for {
		req := <-w.requests
		if err := req.Start(); err != nil {
			slog.Error("process failed to start",
				slog.String("id", req.getShortId()),
				slog.Any("err", err),
			)
		}
		done <- w
	}
}
