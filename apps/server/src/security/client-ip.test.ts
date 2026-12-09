import { describe, expect, it } from 'vitest'
import { clientIp, compileProxyTrust } from './client-ip.js'

const handshake = (address: string, forwardedFor?: string | string[]) => ({
  address,
  headers: forwardedFor === undefined ? {} : { 'x-forwarded-for': forwardedFor },
})

const privateProxies = compileProxyTrust(['loopback', 'uniquelocal'])
const nobody = compileProxyTrust([])

describe('clientIp', () => {
  it('skips trusted hops and takes the first untrusted entry from the right', () => {
    expect(clientIp(handshake('172.18.0.2', '203.0.113.7, 10.0.0.1'), privateProxies)).toBe(
      '203.0.113.7',
    )
  })

  /* Entries left of the first untrusted one were written by the client and prove nothing. */
  it('ignores what a client prepended to the header', () => {
    expect(clientIp(handshake('172.18.0.2', '6.6.6.6, 203.0.113.7'), privateProxies)).toBe(
      '203.0.113.7',
    )
  })

  it('reads a header that arrives repeated as one list', () => {
    expect(clientIp(handshake('172.18.0.2', ['6.6.6.6', '203.0.113.7']), privateProxies)).toBe(
      '203.0.113.7',
    )
  })

  it('ignores X-Forwarded-For when no proxy is trusted, where any client could forge it', () => {
    expect(clientIp(handshake('10.0.0.5', '203.0.113.7'), nobody)).toBe('10.0.0.5')
  })

  it('ignores X-Forwarded-For from a public peer, which reached the port directly', () => {
    expect(clientIp(handshake('198.51.100.9', '203.0.113.7'), privateProxies)).toBe('198.51.100.9')
    expect(clientIp(handshake('2001:db8::1', '203.0.113.7'), privateProxies)).toBe('2001:db8::1')
  })

  /* A private address is not a proxy by being private: only the configured ones are. */
  it('ignores X-Forwarded-For from a private peer that is not a trusted proxy', () => {
    const traefikOnly = compileProxyTrust(['172.18.0.2/32'])
    expect(clientIp(handshake('10.0.0.5', '203.0.113.7'), traefikOnly)).toBe('10.0.0.5')
    expect(clientIp(handshake('172.18.0.2', '203.0.113.7'), traefikOnly)).toBe('203.0.113.7')
  })

  it('trusts loopback and every unique-local range when told to', () => {
    for (const proxy of ['127.0.0.1', '10.1.2.3', '172.31.0.2', '192.168.1.1', '::1', 'fd00::2']) {
      expect(clientIp(handshake(proxy, '203.0.113.7'), privateProxies)).toBe('203.0.113.7')
    }
    expect(clientIp(handshake('172.32.0.2', '203.0.113.7'), privateProxies)).toBe('172.32.0.2')
  })

  it('falls back to the socket address when the proxy sent no header', () => {
    expect(clientIp(handshake('172.18.0.2'), privateProxies)).toBe('172.18.0.2')
  })

  it('folds an IPv4-mapped IPv6 address onto its IPv4 form', () => {
    expect(clientIp(handshake('::ffff:198.51.100.9'), nobody)).toBe('198.51.100.9')
    expect(clientIp(handshake('::ffff:172.18.0.2', '203.0.113.7'), privateProxies)).toBe(
      '203.0.113.7',
    )
  })
})
