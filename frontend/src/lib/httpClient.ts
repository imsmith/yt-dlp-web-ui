async function fetcher(url: string, opt?: RequestInit, controller?: AbortController): Promise<string> {
  const jwt = localStorage.getItem('token')

  if (opt && !opt.headers) {
    opt.headers = {
      'Content-Type': 'application/json',
    }
  }

  const res = await fetch(url, {
    ...opt,
    headers: {
      ...opt?.headers,
      'X-Authentication': jwt ?? ''
    },
    signal: controller?.signal
  })

  if (!res.ok) {
    throw await res.text()
  }

  return res.text()
}

export async function ffetch<T>(url: string, opt?: RequestInit, controller?: AbortController): Promise<T> {
  const text = await fetcher(url, opt, controller)
  try {
    return JSON.parse(text) as T
  } catch {
    return text as T
  }
}
