import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'
import proxyaddr from '@fastify/proxy-addr'

/** Whether the hop at `address`, `hop` steps from this process, is a proxy we trust. */
export type ProxyTrust = (address: string, hop: number) => boolean

/**
 * Compiles TRUSTED_PROXIES once, for Fastify's `trustProxy` and for the socket
 * handshake alike, so both name the same client. Empty trusts nobody.
 */
export function compileProxyTrust(proxies: readonly string[]): ProxyTrust {
  return proxies.length === 0 ? () => false : proxyaddr.compile([...proxies])
}

/**
 * The address abuse limits are keyed on: the rightmost X-Forwarded-For entry that is not
 * itself a trusted proxy, which is the same walk Fastify does for `request.ip`. A peer
 * outside the trusted set is the client, whatever header it sends.
 */
export function clientIp(
  handshake: { address: string; headers: IncomingHttpHeaders },
  trust: ProxyTrust,
): string {
  // proxy-addr reads only the peer address and the headers, and splits a string header.
  const forwarded = handshake.headers['x-forwarded-for']
  const request = {
    socket: { remoteAddress: handshake.address },
    connection: { remoteAddress: handshake.address },
    headers: {
      ...handshake.headers,
      'x-forwarded-for': Array.isArray(forwarded) ? forwarded.join(', ') : forwarded,
    },
  } as unknown as IncomingMessage
  return unmapped(proxyaddr(request, trust))
}

/** `::ffff:1.2.3.4` and `1.2.3.4` are one client and must share one bucket. */
function unmapped(address: string): string {
  return address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address
}
