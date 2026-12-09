import { describe, expect, it } from 'vitest'
import { createConnectionCap } from './connection-cap.js'

describe('createConnectionCap', () => {
  it('refuses an address once it holds its share', () => {
    const cap = createConnectionCap({ max: 10, maxPerIp: 2 })
    cap.opened('203.0.113.7')
    cap.opened('203.0.113.7')
    expect(cap.admit('203.0.113.7')).toBe(false)
    expect(cap.admit('198.51.100.1')).toBe(true)
  })

  it('refuses everybody once the server is full', () => {
    const cap = createConnectionCap({ max: 2, maxPerIp: 5 })
    cap.opened('203.0.113.7')
    cap.opened('198.51.100.1')
    expect(cap.admit('192.0.2.1')).toBe(false)
  })

  it('gives the slot back when the connection closes', () => {
    const cap = createConnectionCap({ max: 1, maxPerIp: 1 })
    cap.opened('203.0.113.7')
    cap.closed('203.0.113.7')
    expect(cap.admit('203.0.113.7')).toBe(true)
    expect(cap.total()).toBe(0)
  })

  it('never counts below zero on a stray close', () => {
    const cap = createConnectionCap({ max: 1, maxPerIp: 1 })
    cap.closed('203.0.113.7')
    cap.opened('203.0.113.7')
    expect(cap.admit('198.51.100.1')).toBe(false)
  })
})
