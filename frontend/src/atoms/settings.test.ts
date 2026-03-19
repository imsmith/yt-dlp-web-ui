import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createStore } from 'jotai'

// Mock localStorage and window.location before importing atoms
const localStorageMock = {
  getItem: vi.fn().mockReturnValue(null),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
  length: 0,
  key: vi.fn(),
}
vi.stubGlobal('localStorage', localStorageMock)

// Set window.location defaults for the module-level code in settings.ts
Object.defineProperty(window, 'location', {
  value: {
    hostname: 'localhost',
    port: '8080',
    protocol: 'http:',
  },
  writable: true,
})

// Mock the httpClient module since it has side effects
vi.mock('../lib/httpClient', () => ({
  ffetch: vi.fn(),
}))

// Mock the utils module to avoid window.matchMedia dependency
vi.mock('../utils', () => ({
  prefersDarkMode: () => false,
}))

describe('settings atoms', () => {
  beforeEach(() => {
    localStorageMock.getItem.mockReturnValue(null)
  })

  it('apiEndpoint atom produces correct URL format', async () => {
    const {
      apiEndpoint,
      serverAddressState,
      serverPortState,
      servedFromReverseProxyState,
      servedFromReverseProxySubDirState,
    } = await import('./settings')

    const store = createStore()

    // Set atom values: not behind reverse proxy, standard addr:port
    store.set(serverAddressState, 'myhost.local')
    store.set(serverPortState, 9090)
    store.set(servedFromReverseProxyState, false)
    store.set(servedFromReverseProxySubDirState, '')

    const endpoint = store.get(apiEndpoint)
    expect(endpoint).toBe('http://myhost.local:9090/api/v1')
  })

  it('apiEndpoint strips trailing slash from address:port', async () => {
    const {
      apiEndpoint,
      serverAddressState,
      serverPortState,
      servedFromReverseProxyState,
      servedFromReverseProxySubDirState,
    } = await import('./settings')

    const store = createStore()
    store.set(serverAddressState, 'myhost.local')
    store.set(serverPortState, 9090)
    store.set(servedFromReverseProxyState, false)
    store.set(servedFromReverseProxySubDirState, '')

    const endpoint = store.get(apiEndpoint)
    expect(endpoint).not.toMatch(/\/\/api/)
  })

  it('apiEndpoint handles reverse proxy mode', async () => {
    const {
      apiEndpoint,
      serverAddressState,
      servedFromReverseProxyState,
      servedFromReverseProxySubDirState,
    } = await import('./settings')

    const store = createStore()
    store.set(serverAddressState, 'proxy.example.com')
    store.set(servedFromReverseProxyState, true)
    store.set(servedFromReverseProxySubDirState, '')

    const endpoint = store.get(apiEndpoint)
    expect(endpoint).toBe('http://proxy.example.com/api/v1')
  })

  it('apiEndpoint handles reverse proxy with subdirectory', async () => {
    const {
      apiEndpoint,
      serverAddressState,
      servedFromReverseProxyState,
      servedFromReverseProxySubDirState,
    } = await import('./settings')

    const store = createStore()
    store.set(serverAddressState, 'proxy.example.com')
    store.set(servedFromReverseProxyState, true)
    store.set(servedFromReverseProxySubDirState, 'ytdl')

    const endpoint = store.get(apiEndpoint)
    // With subdir, serverAddressAndPortState returns "proxy.example.com/ytdl/"
    // apiEndpoint strips trailing slash then appends /api/v1
    expect(endpoint).toMatch(/\/api\/v1$/)
    expect(endpoint).toContain('ytdl')
  })

  it('serverAddressState defaults to window.location.hostname', async () => {
    const { serverAddressState } = await import('./settings')
    const store = createStore()
    const addr = store.get(serverAddressState)
    expect(addr).toBe('localhost')
  })

  it('serverPortState defaults to window.location.port', async () => {
    const { serverPortState } = await import('./settings')
    const store = createStore()
    const port = store.get(serverPortState)
    expect(port).toBe(8080)
  })
})
