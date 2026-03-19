import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RPCClient } from './rpcClient'

// Access private methods via casting for testing
type RPCClientPrivate = {
  argsSanitizer(args: string): string[]
  headers(): Record<string, string>
}

function getPrivate(client: RPCClient): RPCClientPrivate {
  return client as unknown as RPCClientPrivate
}

describe('RPCClient', () => {
  describe('constructor', () => {
    it('sets baseURL and token', () => {
      const client = new RPCClient('http://localhost:8080', 'my-token')
      // Verify through headers() that the token is stored
      const headers = getPrivate(client).headers()
      expect(headers['X-Authentication']).toBe('my-token')
    })

    it('sets empty token header when no token provided', () => {
      const client = new RPCClient('http://localhost:8080')
      const headers = getPrivate(client).headers()
      expect(headers['X-Authentication']).toBe('')
    })

    it('sets Content-Type header', () => {
      const client = new RPCClient('http://localhost:8080')
      const headers = getPrivate(client).headers()
      expect(headers['Content-Type']).toBe('application/json')
    })
  })

  describe('argsSanitizer', () => {
    it('splits on whitespace', () => {
      const client = new RPCClient('http://localhost:8080')
      const result = getPrivate(client).argsSanitizer('--format best --no-mtime')
      expect(result).toEqual(['--format', 'best', '--no-mtime'])
    })

    it('handles double-quoted strings', () => {
      const client = new RPCClient('http://localhost:8080')
      const result = getPrivate(client).argsSanitizer('--output "my file.mp4" --no-mtime')
      expect(result).toEqual(['--output', '"my file.mp4"', '--no-mtime'])
    })

    it('handles single-quoted strings', () => {
      const client = new RPCClient('http://localhost:8080')
      const result = getPrivate(client).argsSanitizer("--output 'my file.mp4' --no-mtime")
      expect(result).toEqual(['--output', "'my file.mp4'", '--no-mtime'])
    })

    it('returns empty array for empty string', () => {
      const client = new RPCClient('http://localhost:8080')
      const result = getPrivate(client).argsSanitizer('')
      expect(result).toEqual([])
    })

    it('handles multiple spaces between args', () => {
      const client = new RPCClient('http://localhost:8080')
      const result = getPrivate(client).argsSanitizer('--format   best    --no-mtime')
      expect(result).toEqual(['--format', 'best', '--no-mtime'])
    })
  })

  describe('download', () => {
    let client: RPCClient
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
      client = new RPCClient('http://localhost:8080', 'test-token')
      fetchMock = vi.fn().mockResolvedValue({
        json: () => Promise.resolve({ success: true }),
      })
      vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('returns early for empty URL', () => {
      const result = client.download({ url: '', args: '' })
      expect(result).toBeUndefined()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('calls /exec for non-playlist download', async () => {
      await client.download({
        url: 'https://youtube.com/watch?v=abc123',
        args: '--no-mtime',
      })
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/exec',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'X-Authentication': 'test-token',
          }),
        })
      )
    })

    it('calls /execPlaylist for playlist download', async () => {
      await client.download({
        url: 'https://youtube.com/playlist?list=abc123',
        args: '--no-mtime',
        playlist: true,
      })
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/execPlaylist',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('strips ?list from URL for non-playlist downloads', async () => {
      await client.download({
        url: 'https://youtube.com/watch?v=abc123?list=xyz',
        args: '',
      })
      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.URL).toBe('https://youtube.com/watch?v=abc123')
    })
  })

  describe('HTTP methods via public API', () => {
    let client: RPCClient
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
      client = new RPCClient('http://localhost:8080', 'test-token')
      fetchMock = vi.fn().mockResolvedValue({
        json: () => Promise.resolve([]),
      })
      vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('running() issues GET to /running', async () => {
      await client.running()
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/running',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('kill() issues POST to /kill/:id', async () => {
      await client.kill('abc-123')
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/kill/abc-123',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('freeSpace() issues GET to /freeSpace', async () => {
      await client.freeSpace()
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/freeSpace',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('killAll() issues POST to /killAll', async () => {
      await client.killAll()
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/killAll',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('directoryTree() issues GET to /directoryTree', async () => {
      await client.directoryTree()
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/directoryTree',
        expect.objectContaining({ method: 'GET' })
      )
    })

    it('clearCompleted() issues POST to /clearCompleted', async () => {
      await client.clearCompleted()
      expect(fetchMock).toHaveBeenCalledWith(
        'http://localhost:8080/clearCompleted',
        expect.objectContaining({ method: 'POST' })
      )
    })

    it('includes auth header in requests', async () => {
      await client.running()
      expect(fetchMock).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Authentication': 'test-token',
          }),
        })
      )
    })
  })
})
