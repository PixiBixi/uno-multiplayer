import proxyaddr from '@fastify/proxy-addr'
import { z } from 'zod'

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  /* 5050, not 5000: macOS Control Center binds 5000 for the AirPlay receiver,
     so a 5000 default fails on any Mac with AirPlay on. */
  PORT: z.coerce.number().int().min(1).max(65535).default(5050),
  /** Comma-separated allowlist. Empty means same-origin only. */
  CORS_ORIGIN: z.string().default(''),
  /**
   * Whether players reach this server over HTTPS - directly, or through a proxy
   * that terminates TLS. Governs the two headers that only make sense when that
   * is true; http.ts explains what each does when the premise is wrong.
   *
   * Defaults to false because that is how the project ships and how the README's
   * quickstart runs it: `docker compose up` then open http://localhost:5050.
   *
   * Deliberately strict about spelling. A security flag that read `TRUE` as false
   * would be worse than one that refuses to boot.
   */
  BEHIND_TLS: z.enum(['true', 'false']).default('false'),
  /**
   * Comma-separated proxies whose X-Forwarded-For is believed: addresses, CIDRs, or
   * `loopback`, `linklocal`, `uniquelocal`. Empty trusts nobody. Unset keeps the old
   * coupling to BEHIND_TLS (`loopback,uniquelocal`) so existing deployments keep their IPs.
   */
  TRUSTED_PROXIES: z.string().optional(),
  GRACE_PERIOD_MS: z.coerce.number().int().min(0).default(60_000),
  MAX_ROOMS: z.coerce.number().int().min(1).default(500),
  /** Path to the built client. Empty means serve nothing (API only). */
  STATIC_ROOT: z.string().default(''),
  /** Token bucket for game moves. Generous for a human, hostile to a script. */
  MOVE_BURST: z.coerce.number().int().min(1).default(20),
  MOVE_PER_SECOND: z.coerce.number().min(0.1).default(2),
  /** Chat is tighter: flooding it costs everyone else attention. */
  CHAT_BURST: z.coerce.number().int().min(1).default(5),
  CHAT_PER_SECOND: z.coerce.number().min(0.1).default(0.5),
  /**
   * WebRTC voice. Empty disables the part it configures rather than failing the
   * boot: a table with no TURN still plays, it just loses the players whose NAT
   * needs a relay.
   */
  TURN_URL: z.string().default(''),
  /** Shared with coturn's `static-auth-secret`. The only coupling between them. */
  TURN_SECRET: z.string().default(''),
  TURN_TTL_SECONDS: z.coerce.number().int().min(60).default(86_400),
  STUN_URL: z.string().default(''),
  /*
   * Tighter still, because a room costs far more than a message: it holds a seat, a deck
   * and up to three timers until somebody leaves it. Three in a burst then one every ten
   * seconds is beyond what anyone opening a table for friends will notice.
   *
   * Keyed by client IP (see client-ip.ts), so a script that reconnects gets no fresh
   * bucket. MAX_ROOMS_PER_IP bounds what one address holds whatever the rate.
   */
  CREATE_BURST: z.coerce.number().int().min(1).default(3),
  CREATE_PER_SECOND: z.coerce.number().min(0.01).default(0.1),
  /** Rooms one client IP may hold at once, so one address cannot reach MAX_ROOMS alone. */
  MAX_ROOMS_PER_IP: z.coerce.number().int().min(1).default(10),
  /** Joins per client IP: room for a family behind one NAT, slow for a code guesser. */
  JOIN_BURST: z.coerce.number().int().min(1).default(10),
  JOIN_PER_SECOND: z.coerce.number().min(0.01).default(0.5),
  /** voice:join and voice:mute per client IP; each one fans out to the whole table. */
  VOICE_CONTROL_BURST: z.coerce.number().int().min(1).default(20),
  VOICE_CONTROL_PER_SECOND: z.coerce.number().min(0.1).default(2),
  /** Lobby and match control (configure, start, next round, restart, rejoin), one shared bucket. */
  CONTROL_BURST: z.coerce.number().int().min(1).default(20),
  CONTROL_PER_SECOND: z.coerce.number().min(0.1).default(2),
  /**
   * Open Socket.IO connections. Per IP leaves room for a household or an office behind one
   * address, each with a few tabs; the total bounds memory, a zlib context per socket.
   */
  MAX_CONNECTIONS: z.coerce.number().int().min(1).default(500),
  MAX_CONNECTIONS_PER_IP: z.coerce.number().int().min(1).default(32),
  /**
   * Every event one socket sends, charged before its payload is parsed. Above the
   * per-event budgets and a voice join's burst of WebRTC candidates; below a flood.
   */
  SOCKET_MESSAGE_BURST: z.coerce.number().int().min(1).default(120),
  SOCKET_MESSAGES_PER_SECOND: z.coerce.number().min(1).default(40),
  /** Multiplies every bot delay and the absent-turn grace; lowered only to speed up e2e. */
  BOT_DELAY_FACTOR: z.coerce.number().min(0.01).max(1).default(1),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
})

export type LogLevel = z.infer<typeof envSchema>['LOG_LEVEL']

export type Config = {
  nodeEnv: 'development' | 'test' | 'production'
  host: string
  port: number
  corsOrigins: string[]
  behindTls: boolean
  /** Read by Fastify and by the socket handshake alike, see client-ip.ts. */
  trustedProxies: string[]
  gracePeriodMs: number
  maxRooms: number
  staticRoot: string | null
  moveBurst: number
  movePerSecond: number
  chatBurst: number
  chatPerSecond: number
  createBurst: number
  createPerSecond: number
  maxRoomsPerIp: number
  joinBurst: number
  joinPerSecond: number
  voiceControlBurst: number
  voiceControlPerSecond: number
  controlBurst: number
  controlPerSecond: number
  turnUrl: string | null
  turnSecret: string | null
  turnTtlSeconds: number
  stunUrl: string | null
  maxConnections: number
  maxConnectionsPerIp: number
  socketMessageBurst: number
  socketMessagesPerSecond: number
  botDelayFactor: number
  logLevel: LogLevel
}

/**
 * The one place allowed to throw: a misconfigured environment must stop the boot
 * rather than surface later as confusing runtime behaviour.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env)
  return {
    nodeEnv: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    corsOrigins: parsed.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0),
    behindTls: parsed.BEHIND_TLS === 'true',
    trustedProxies: trustedProxies(parsed.TRUSTED_PROXIES, parsed.BEHIND_TLS === 'true'),
    gracePeriodMs: parsed.GRACE_PERIOD_MS,
    maxRooms: parsed.MAX_ROOMS,
    staticRoot: parsed.STATIC_ROOT.trim().length > 0 ? parsed.STATIC_ROOT.trim() : null,
    moveBurst: parsed.MOVE_BURST,
    movePerSecond: parsed.MOVE_PER_SECOND,
    chatBurst: parsed.CHAT_BURST,
    chatPerSecond: parsed.CHAT_PER_SECOND,
    createBurst: parsed.CREATE_BURST,
    createPerSecond: parsed.CREATE_PER_SECOND,
    maxRoomsPerIp: parsed.MAX_ROOMS_PER_IP,
    joinBurst: parsed.JOIN_BURST,
    joinPerSecond: parsed.JOIN_PER_SECOND,
    voiceControlBurst: parsed.VOICE_CONTROL_BURST,
    voiceControlPerSecond: parsed.VOICE_CONTROL_PER_SECOND,
    controlBurst: parsed.CONTROL_BURST,
    controlPerSecond: parsed.CONTROL_PER_SECOND,
    turnUrl: parsed.TURN_URL.trim().length > 0 ? parsed.TURN_URL.trim() : null,
    turnSecret: parsed.TURN_SECRET.length > 0 ? parsed.TURN_SECRET : null,
    turnTtlSeconds: parsed.TURN_TTL_SECONDS,
    stunUrl: parsed.STUN_URL.trim().length > 0 ? parsed.STUN_URL.trim() : null,
    maxConnections: parsed.MAX_CONNECTIONS,
    maxConnectionsPerIp: parsed.MAX_CONNECTIONS_PER_IP,
    socketMessageBurst: parsed.SOCKET_MESSAGE_BURST,
    socketMessagesPerSecond: parsed.SOCKET_MESSAGES_PER_SECOND,
    botDelayFactor: parsed.BOT_DELAY_FACTOR,
    logLevel: parsed.LOG_LEVEL,
  }
}

/** Fails the boot on an entry proxy-addr cannot parse, rather than trusting less than asked. */
function trustedProxies(raw: string | undefined, behindTls: boolean): string[] {
  if (raw === undefined) return behindTls ? ['loopback', 'uniquelocal'] : []
  const list = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  proxyaddr.compile(list)
  return list
}
