import type { DLMetadata, LiveStreamProgress, RPCResult } from '../types'

type DownloadRequestArgs = {
  url: string,
  args: string,
  pathOverride?: string,
  renameTo?: string,
  playlist?: boolean
}

export class RPCClient {
  private baseURL: string
  private readonly token?: string

  constructor(baseURL: string, token?: string) {
    this.baseURL = baseURL
    this.token = token
  }

  private argsSanitizer(args: string): string[] {
    const splitOnlyWhitespaces = /[^\s"']+|"([^"]*)"|'([^']*)'/gm

    return args
      .match(splitOnlyWhitespaces)
      ?.map(a => a.trim())
      .filter(Boolean) ?? []
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'X-Authentication': this.token ?? '',
    }
  }

  private async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseURL}${path}`, {
      method: 'GET',
      headers: this.headers(),
    })
    return res.json()
  }

  private async post<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseURL}${path}`, {
      method: 'POST',
      headers: this.headers(),
      body: body != null ? JSON.stringify(body) : undefined,
    })
    return res.json()
  }

  private async del<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseURL}${path}`, {
      method: 'DELETE',
      headers: this.headers(),
    })
    return res.json()
  }

  public download(req: DownloadRequestArgs) {
    if (!req.url) {
      return
    }

    const rename = req.args.includes('-o')
      ? req.args
        .substring(req.args.indexOf('-o'))
        .replaceAll("'", '')
        .replaceAll('"', '')
        .split('-o')
        .map(s => s.trim())
        .join('')
        .split(' ')
        .at(0) ?? ''
      : ''

    const sanitizedArgs = this.argsSanitizer(
      req.args
        .replace('-o', '')
        .replace(rename, '')
    )

    const payload = {
      URL: req.playlist ? req.url : req.url.split('?list').at(0)!,
      Params: sanitizedArgs,
      Path: req.pathOverride,
      Rename: req.renameTo || rename,
    }

    if (req.playlist) {
      return this.post('/execPlaylist', payload)
    }
    return this.post('/exec', payload)
  }

  public formats(url: string) {
    if (url) {
      return this.post<DLMetadata>('/formats', {
        URL: url.split('?list').at(0)!,
      })
    }
  }

  public running() {
    return this.get<RPCResult[]>('/running')
  }

  public kill(id: string) {
    return this.post(`/kill/${id}`)
  }

  public retry(id: string) {
    return this.post<string>(`/retry/${id}`)
  }

  public clear(id: string) {
    return this.post(`/clear/${id}`)
  }

  public killAll() {
    return this.post('/killAll')
  }

  public freeSpace() {
    return this.get<number>('/freeSpace')
  }

  public directoryTree() {
    return this.get<string[]>('/directoryTree')
  }

  public execLivestream(url: string) {
    return this.post('/execLivestream', { URL: url })
  }

  public progressLivestream() {
    return this.get<LiveStreamProgress>('/livestream/progress')
  }

  public killLivestream(url: string) {
    return this.post('/livestream/kill', { url })
  }

  public killAllLivestream() {
    return this.post('/livestream/killAll')
  }

  public updateExecutable() {
    return this.post('/updateBinary')
  }

  public clearCompleted() {
    return this.post('/clearCompleted')
  }
}
