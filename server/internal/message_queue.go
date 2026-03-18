package internal

import (
	"context"
	"errors"
	"log/slog"

	"github.com/marcopiovanello/yt-dlp-web-ui/v3/server/config"
	"golang.org/x/sync/semaphore"
)

const queueName = "process:pending"

type MessageQueue struct {
	concurrency int
	downloadCh  chan *Process
	metadataCh  chan *Process
}

// Creates a new message queue.
// By default it will be created with a size equals to nthe number of logical
// CPU cores -1.
// The queue size can be set via the qs flag.
func NewMessageQueue() (*MessageQueue, error) {
	qs := config.Instance().QueueSize

	if qs <= 0 {
		return nil, errors.New("invalid queue size")
	}

	return &MessageQueue{
		concurrency: qs,
		downloadCh:  make(chan *Process, 256),
		metadataCh:  make(chan *Process, 256),
	}, nil
}

// Publish a message to the queue and set the task to a pending state.
func (m *MessageQueue) Publish(p *Process) {
	// needs to have an id set before
	p.SetPending()

	m.downloadCh <- p
	m.metadataCh <- p
}

func (m *MessageQueue) SetupConsumers() {
	go m.downloadConsumer()
	go m.metadataSubscriber()
}

// Setup the consumer listener which reads from the channel and triggers the
// "download" action.
func (m *MessageQueue) downloadConsumer() {
	sem := semaphore.NewWeighted(int64(m.concurrency))

	for p := range m.downloadCh {
		sem.Acquire(context.Background(), 1)

		slog.Info("received process from channel",
			slog.String("queue", queueName),
			slog.String("consumer", "downloadConsumer"),
			slog.String("id", p.getShortId()),
		)

		if p.Progress.Status != StatusCompleted {
			slog.Info("started process",
				slog.String("queue", queueName),
				slog.String("id", p.getShortId()),
			)
			if p.Livestream {
				// livestreams have higher priority and they ignore the semaphore
				go func(p *Process) {
					defer sem.Release(1)
					if err := p.Start(); err != nil {
						slog.Error("process failed to start",
							slog.String("id", p.getShortId()),
							slog.Any("err", err),
						)
					}
				}(p)
			} else {
				func(p *Process) {
					defer sem.Release(1)
					if err := p.Start(); err != nil {
						slog.Error("process failed to start",
							slog.String("id", p.getShortId()),
							slog.Any("err", err),
						)
					}
				}(p)
			}
		} else {
			sem.Release(1)
		}
	}
}

// Setup the metadata consumer listener which reads from the channel and adds
// metadata to each download.
func (m *MessageQueue) metadataSubscriber() {
	// How many concurrent metadata fetcher jobs are spawned
	// Since there's ongoing downloads, 1 job at time seems a good compromise
	sem := semaphore.NewWeighted(1)

	for p := range m.metadataCh {
		sem.Acquire(context.Background(), 1)

		slog.Info("received process from channel",
			slog.String("queue", queueName),
			slog.String("consumer", "metadataConsumer"),
			slog.String("id", p.getShortId()),
		)

		if p.Progress.Status == StatusCompleted {
			slog.Warn("proccess has an illegal state",
				slog.String("id", p.getShortId()),
				slog.Int("status", p.Progress.Status),
			)
			sem.Release(1)
			continue
		}

		func(p *Process) {
			defer sem.Release(1)
			if err := p.SetMetadata(); err != nil {
				slog.Error("failed to retrieve metadata",
					slog.String("id", p.getShortId()),
					slog.String("err", err.Error()),
				)
			}
		}(p)
	}
}
