import { describe, it, expect } from 'vitest'
import {
  validateIP,
  validateDomain,
  ellipsis,
  toFormatArgs,
  formatSize,
  formatSpeedMiB,
  datetimeCompareFunc,
} from './utils'

describe('datetimeCompareFunc', () => {
  it('returns negative when a is earlier than b', () => {
    const result = datetimeCompareFunc('2024-01-01T00:00:00Z', '2024-06-01T00:00:00Z')
    expect(result).toBeLessThan(0)
  })

  it('returns positive when a is later than b', () => {
    const result = datetimeCompareFunc('2024-06-01T00:00:00Z', '2024-01-01T00:00:00Z')
    expect(result).toBeGreaterThan(0)
  })

  it('returns zero for equal dates', () => {
    const result = datetimeCompareFunc('2024-01-01T00:00:00Z', '2024-01-01T00:00:00Z')
    expect(result).toBe(0)
  })

  it('works with date-only strings', () => {
    const result = datetimeCompareFunc('2023-01-01', '2024-01-01')
    expect(result).toBeLessThan(0)
  })

  it('can be used as an Array.sort comparator', () => {
    const dates = ['2024-03-01', '2024-01-01', '2024-02-01']
    const sorted = [...dates].sort(datetimeCompareFunc)
    expect(sorted).toEqual(['2024-01-01', '2024-02-01', '2024-03-01'])
  })
})

describe('validateIP', () => {
  it('accepts valid IPv4 addresses', () => {
    expect(validateIP('192.168.1.1')).toBe(true)
    expect(validateIP('0.0.0.0')).toBe(true)
    expect(validateIP('255.255.255.255')).toBe(true)
  })

  it('rejects invalid IPv4 addresses', () => {
    expect(validateIP('256.0.0.0')).toBe(false)
    expect(validateIP('1.2.3')).toBe(false)
    expect(validateIP('not-an-ip')).toBe(false)
    expect(validateIP('')).toBe(false)
  })
})

describe('validateDomain', () => {
  it('accepts valid domains', () => {
    expect(validateDomain('example.com')).toBe(true)
    expect(validateDomain('www.example.com')).toBe(true)
    expect(validateDomain('sub.domain.co.uk')).toBe(true)
  })

  it('accepts localhost with slug', () => {
    expect(validateDomain('localhost/my-path')).toBe(true)
  })

  it('rejects empty strings', () => {
    expect(validateDomain('')).toBe(false)
  })
})

describe('ellipsis', () => {
  it('truncates strings longer than limit', () => {
    expect(ellipsis('hello world', 5)).toBe('hello...')
  })

  it('does not truncate strings shorter than limit', () => {
    expect(ellipsis('hi', 10)).toBe('hi')
  })

  it('does not truncate strings equal to limit', () => {
    expect(ellipsis('hello', 5)).toBe('hello')
  })
})

describe('toFormatArgs', () => {
  it('returns empty string for empty array', () => {
    expect(toFormatArgs([])).toBe('')
  })

  it('returns single format code', () => {
    expect(toFormatArgs(['bestvideo'])).toBe(' -f bestvideo')
  })

  it('combines multiple format codes with +', () => {
    expect(toFormatArgs(['bestvideo', 'bestaudio'])).toBe(' -f bestvideo+bestaudio')
  })
})

describe('formatSize', () => {
  it('formats bytes', () => {
    expect(formatSize(500)).toBe('500 B')
  })

  it('formats KiB', () => {
    expect(formatSize(1024)).toBe('1.00 KiB')
  })

  it('formats MiB', () => {
    expect(formatSize(1024 * 1024)).toBe('1.00 MiB')
  })

  it('formats GiB', () => {
    expect(formatSize(1024 * 1024 * 1024)).toBe('1.00 GiB')
  })

  it('formats zero bytes', () => {
    expect(formatSize(0)).toBe('0 B')
  })
})

describe('formatSpeedMiB', () => {
  it('converts bytes/s to MiB/s', () => {
    expect(formatSpeedMiB(1_048_576)).toBe('1.00 MiB/s')
  })

  it('formats fractional MiB/s', () => {
    expect(formatSpeedMiB(524_288)).toBe('0.50 MiB/s')
  })

  it('formats zero', () => {
    expect(formatSpeedMiB(0)).toBe('0.00 MiB/s')
  })
})
