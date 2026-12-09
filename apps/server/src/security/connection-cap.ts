/**
 * Open transport connections, in total and per client IP. Checked when a handshake
 * arrives, counted when it becomes a connection and released when that closes.
 */
export type ConnectionCap = {
  admit(ip: string): boolean
  opened(ip: string): void
  closed(ip: string): void
  total(): number
}

export function createConnectionCap(options: { max: number; maxPerIp: number }): ConnectionCap {
  const perIp = new Map<string, number>()
  let total = 0

  return {
    admit(ip) {
      return total < options.max && (perIp.get(ip) ?? 0) < options.maxPerIp
    },
    opened(ip) {
      total += 1
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1)
    },
    closed(ip) {
      const left = (perIp.get(ip) ?? 0) - 1
      // Dropped at zero, so the map holds only addresses with something open.
      if (left > 0) perIp.set(ip, left)
      else perIp.delete(ip)
      total = Math.max(0, total - 1)
    },
    total() {
      return total
    },
  }
}
