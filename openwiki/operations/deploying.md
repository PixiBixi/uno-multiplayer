# Deploying

A multi-stage `Dockerfile` producing a non-root image with a `HEALTHCHECK`, serving
both the API and the built client from one process.

```bash
docker compose up --build      # then open http://localhost:5050
```

Create a game and the lobby offers two ways to share it: **Copy code** for a
six-character code to read out loud, and **Copy link** for
`http://localhost:5050/?room=K7QM2X`, which prefills the field for whoever opens it.

Copying works over plain HTTP as well as HTTPS. `navigator.clipboard` does not exist
outside a secure context, so `apps/web/src/lib/clipboard.ts` falls back to a
selection-based copy - without it the buttons would work on localhost and silently do
nothing on a self-hosted instance reached by IP.

## Behind Traefik

`compose.traefik.yaml` is ready to use - replace the hostname, the cert resolver
and the network name.

**No WebSocket configuration is needed.** Traefik proxies the upgrade itself,
unlike nginx where omitting the `Upgrade` and `Connection` headers is the classic
way to break Socket.IO. That is verified rather than assumed: the full Playwright
suite plays complete multi-player games through a real Traefik with only four
routing labels and nothing else.

Three things that do matter:

- **`BEHIND_TLS=true`.** Traefik terminates TLS, so the container speaks plain HTTP
  while players arrive over HTTPS. Without the flag the app drops HSTS.
- **No `ports:` mapping.** Traefik reaches the container over the shared network;
  publishing 5050 on the host adds a plain-HTTP way in that bypasses TLS.
- **`external: true` on the network.** Without it compose creates a second network
  Traefik never watches, and every request 404s.

On **Docker 29 or newer**, Traefik releases before v3.6 fail to read the Docker
provider at all - `client version 1.24 is too old` in the Traefik log, and every
route 404s with nothing in the app's own log. Upgrade Traefik or set
`DOCKER_API_VERSION=1.44` on it.

## `BEHIND_TLS` and why it defaults to false

It governs the two security headers that assume TLS: HSTS, and the CSP's
`upgrade-insecure-requests`.

It defaults to `false` because those headers do not merely add nothing without TLS,
they **break the app**. `upgrade-insecure-requests` rewrites every asset request to
`https://`, so a server reached at `http://192.168.1.20:5050` answers with CSS and
JS URLs that have no TLS behind them: `ERR_SSL_PROTOCOL_ERROR`, and a blank page.
HSTS is merely dishonest by comparison - browsers ignore it over plain HTTP. Both are
helmet defaults, which `apps/server/src/http.ts` switches off unless the flag says
otherwise.

Which peers may set `X-Forwarded-For` is `TRUSTED_PROXIES`, not this flag; it only falls
back to `BEHIND_TLS` while unset. See [rate limiting](../domain/room-lifecycle.md#rate-limiting).

## Configuration

`apps/server/src/config.ts` parses the environment with Zod and is the one place
allowed to throw: a misconfigured environment must stop the boot rather than
surface later as confusing runtime behaviour.

| Variable                                              | Default                 | Purpose                                                                                                                                                                                                                                                     |
| ----------------------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                                | `5050`                  | Not 5000 - macOS Control Center binds that for AirPlay                                                                                                                                                                                                      |
| `HOST`                                                | `0.0.0.0`               | Listen address                                                                                                                                                                                                                                              |
| `CORS_ORIGIN`                                         | empty                   | Comma-separated allowlist; empty means same-origin only. Also gates the socket handshake, which compares `Origin` with `Host`: a proxy that rewrites `Host` needs the public origin listed here                                                             |
| `BEHIND_TLS`                                          | `false`                 | See above. Only `'true'` or `'false'` - a security flag that read `TRUE` as false would be worse than one that refuses to boot                                                                                                                              |
| `TRUSTED_PROXIES`                                     | unset                   | Peers whose `X-Forwarded-For` is believed: IPs, CIDRs, `loopback`, `linklocal`, `uniquelocal`, comma-separated. Empty trusts none; unset means `loopback,uniquelocal` with `BEHIND_TLS=true`, nobody otherwise. An entry that does not parse stops the boot |
| `GRACE_PERIOD_MS`                                     | `60000`                 | How long a player who disconnects from the lobby keeps their seat; mid-match the seat is kept for the match                                                                                                                                                 |
| `BOT_DELAY_FACTOR`                                    | `1`                     | Multiplies every bot delay and the absent-turn grace, from `0.01` to `1`; lowered only to speed up e2e runs                                                                                                                                                 |
| `MAX_ROOMS`                                           | `500`                   | Cap on concurrent rooms, bounding memory                                                                                                                                                                                                                    |
| `MAX_CONNECTIONS`                                     | `500`                   | Open Socket.IO connections in total, refused at the handshake                                                                                                                                                                                               |
| `MAX_CONNECTIONS_PER_IP`                              | `32`                    | Open connections per client IP: a household or an office behind one address, a few tabs each                                                                                                                                                                |
| `SOCKET_MESSAGE_BURST` / `SOCKET_MESSAGES_PER_SECOND` | `120` / `40`            | Every event one socket sends, charged before its payload is parsed; above a voice join's burst of WebRTC candidates                                                                                                                                         |
| `STATIC_ROOT`                                         | `/app/web` in the image | Built client to serve; empty serves the API alone                                                                                                                                                                                                           |
| `MOVE_BURST` / `MOVE_PER_SECOND`                      | `20` / `2`              | Move rate limit, sized for a human                                                                                                                                                                                                                          |
| `CHAT_BURST` / `CHAT_PER_SECOND`                      | `5` / `0.5`             | Chat rate limit, tighter                                                                                                                                                                                                                                    |
| `CREATE_BURST` / `CREATE_PER_SECOND`                  | `3` / `0.1`             | Room creation, tighter still - a room costs a seat, a deck and up to three timers                                                                                                                                                                           |
| `CONTROL_BURST` / `CONTROL_PER_SECOND`                | `20` / `2`              | Configure, start, next round, restart, rejoin and the three bot actions (add, set level, remove), one bucket shared by all eight                                                                                                                            |
| `MAX_ROOMS_PER_IP`                                    | `10`                    | Rooms one client IP may hold until they are purged, so one address cannot reach `MAX_ROOMS` alone                                                                                                                                                           |
| `JOIN_BURST` / `JOIN_PER_SECOND`                      | `10` / `0.5`            | Joins per client IP: enough for a family behind one NAT, slow for a room code guesser                                                                                                                                                                       |
| `VOICE_CONTROL_BURST` / `..._PER_SECOND`              | `20` / `2`              | `voice:join` and `voice:mute` per client IP, since each one fans out to the whole table                                                                                                                                                                     |
| `TURN_URL`                                            | empty                   | TURN relay for voice chat, e.g. `turn:turn.example.com:3478`. Empty leaves voice on STUN alone                                                                                                                                                              |
| `TURN_SECRET`                                         | empty                   | Must equal coturn's `static-auth-secret`. Empty disables TURN                                                                                                                                                                                               |
| `TURN_TTL_SECONDS`                                    | `86400`                 | Lifetime of a minted credential. Refuses anything under 60                                                                                                                                                                                                  |
| `STUN_URL`                                            | empty                   | STUN server. Worth setting even with TURN, since coturn serves both and a relay that is down takes its STUN with it                                                                                                                                         |
| `LOG_LEVEL`                                           | `info`                  | pino level                                                                                                                                                                                                                                                  |

## Voice chat and TURN

The server mints ephemeral TURN credentials rather than shipping a static user:
the username carries its own expiry and coturn validates it against the shared
secret, so `TURN_SECRET` is the only thing the two services have in common. It is
not a network coupling - the app never connects to coturn, it computes an HMAC.

**Voice needs HTTPS.** `getUserMedia` exists only in a secure context, and
`localhost` is the sole exemption. A deployment reached at `http://192.168.1.20:5050`
plays normally and has no microphone.

**coturn falls back to an unauthenticated open relay when it cannot read its config
file.** It logs a warning and starts anyway, and the official image runs as `nobody`
(uid 65534), so a root-owned `600` config produces exactly that. In
`compose.traefik.yaml` coturn only runs under `--profile turn`, and its entrypoint
exits before `turnserver` starts unless the config is a file uid 65534 can read that
sets `use-auth-secret` and a `static-auth-secret`; the bind mount does not create a
missing file. That guards the start, not the content: after any config change, verify
the config was actually loaded rather than trusting the process:

```bash
# Must list the public IP only. Docker bridge addresses mean the config was ignored.
ss -lunp | grep turnserver
# Must answer 401 with the configured realm, never a successful allocation.
turnutils_uclient -W "$TURN_SECRET" -u probe -n 2 -c -y <public-ip>
```

An empty `docker logs` is not evidence of health: a `syslog` directive in the config
sends the log elsewhere, and no config at all is also quiet.

`CREATE_BURST` and `MAX_ROOMS_PER_IP` are keyed by client IP, so a script that
reconnects gets no fresh allowance. Behind Traefik that IP comes from `X-Forwarded-For`,
believed only from a peer listed in `TRUSTED_PROXIES`. Narrow it to Traefik's own address
or subnet when other containers share its network: anything in the list can forge the
header. The bound on rooms
still rests on `MAX_ROOMS` together with a purge that can actually reclaim them: a socket that moved to another table used to leave its seat holding a dead socket
id, which made `isEmpty()` permanently false and the room permanently irreclaimable. That
is fixed, and it is the reason the ceiling means something.

## One replica, always

Game state lives in memory. There is no Redis adapter and no sticky-session setup,
so **never scale past a single replica** - two would each hold half the rooms and
neither would know about the other. Traefik makes scaling a one-line change, which
is exactly why the compose file says so out loud.

A restart drops games in progress. At a few concurrent tables that is a deliberate
trade for having no datastore to run, back up, or pay for.

## Probing a deployment

The e2e suite runs against an already-running instance, which proves the thing that
actually ships plays a game rather than merely serving files:

```bash
E2E_BASE_URL="https://uno.example.com" npx playwright test
```

One spec skips itself in that mode. It floods the chat to test the scroll
behaviour, which needs a raised `CHAT_BURST` that only the suite-managed server
gets - against a deployed instance the limiter correctly stops it at five messages.
The skip states its reason rather than weakening the assertion.

## The published image

Two workflows publish, and they own different tags on purpose so they cannot race
each other:

| Tag                                   | Written by    | When                       |
| ------------------------------------- | ------------- | -------------------------- |
| `latest`, the full 40-char commit SHA | `ci.yml`      | every green push to `main` |
| `X.Y.Z`, `X.Y`                        | `release.yml` | every version bump         |

The SHA tag is the bare `github.sha`, with no `sha-` prefix - `ci.yml` runs
`docker tag … "$IMAGE:${{ github.sha }}"`. This table claimed a prefix twice; a rollback
typed from a doc that invents a tag fails with `manifest unknown` at the worst moment.

```
ghcr.io/pixibixi/uno-multiplayer:latest
ghcr.io/pixibixi/uno-multiplayer:1.0.0
```

Publishing on every green push - not only on a release - is deliberate. Gating the
image on a version bump means a fix that has not been released yet is not
deployable, and a `docs:` or `test:` commit produces no image at all, so `latest`
lags behind `main`. That was learned in a sibling repo and is recorded in
`cog.toml`.

Versions come from **cocogitto**, which reads the Conventional Commit history: a
`fix:` bumps the patch, a `feat:` the minor, a `!` or `BREAKING CHANGE` the major.
Two profiles are added in `cog.toml` because the defaults leave real releases untagged:
`perf:` bumps a patch, since out of the box it bumps nothing and a release made only of
performance work would produce no tag; `chore:` bumps a patch too, because dependency
bumps are most of what lands here, they change the image that ships, and they arrive
continuously from Renovate - waiting for an unrelated `fix:` to carry them out is how a
shipped change goes untagged. `cog check` runs in CI, so a malformed commit message fails
before it can reach a changelog.

`release.yml` runs in a `release-<ref>` concurrency group with `cancel-in-progress: false`:
two pushes landing together used to compute the same next tag and publish out of order.
Queued runs wait instead of being cancelled, so no bump is lost.

So a deployment is a pull rather than a build on the server:

```bash
docker compose -f compose.traefik.yaml pull
docker compose -f compose.traefik.yaml up -d
```

Two properties worth knowing, because they were the point of doing it this way:

- **The published image is the one that was probed.** The publish step retags the
  image the job just booted and curl-checked - health endpoint, app shell,
  Socket.IO handshake, non-root - rather than building a second time. A rebuild
  would publish something nothing had proved runs.
- **A red build cannot move `latest`.** The job is gated on the lint, unit and e2e
  suites, so `pull` can never fetch an image whose tests failed. The cost is that a
  Dockerfile break is reported after the suites rather than beside them.

Each image `ci.yml` publishes also carries a signed **build provenance attestation**,
pushed to the registry beside it. `latest` is what `docker compose pull` fetches, so it is
the tag that most needs to say where it came from; the semver image from `release.yml` is
the one nobody pulls by accident. Verify a pulled image with:

```bash
gh attestation verify oci://ghcr.io/pixibixi/uno-multiplayer:latest \
  --owner pixibixi
```

The attestation is bound to the digest read back from the registry with
`docker inspect --format='{{index .RepoDigests 0}}'`, not to one computed locally. That
distinction is the whole point: an attestation bound to anything other than what the
registry actually stored proves nothing about what you pull.

Rolling back is the SHA tag: set `image:` to
`ghcr.io/pixibixi/uno-multiplayer:<sha>` and `up -d`. No archaeology, no rebuild
from an old commit.

Publishing needs no secret - `GITHUB_TOKEN` covers GHCR for the repository's own
owner - and it only ever happens from a push to `main`, never from a pull request,
so a fork cannot publish.

## Where the image's inputs come from

`renovate.json` owns every dependency update. `.github/dependabot.yml` is gone, and
running both would have meant duplicate PRs on the same package. The move was not a
preference: Dependabot only maintains SHAs already written, so an action added as `@v4`
stayed unpinned forever, while Renovate's `pinDigests` performs the conversion. Four
properties of that config decide what reaches `latest`:

- **Digests, not tags.** `pinDigests` and `helpers:pinGitHubActionDigests` are why
  `node:26-alpine` in the `Dockerfile`, coturn in `compose.traefik.yaml` and every
  action reference carry a `@sha256:`. A tag moved onto another commit upstream then
  surfaces as a `digest` PR instead of silently changing a build.
- **A five-day cooldown** on majors, minors, patches and digests, because a hijacked
  package is usually spotted and yanked within days. `vulnerabilityAlerts` overrides it,
  so CVE fixes still land at once; `osvVulnerabilityAlerts` adds OSV as a second advisory
  source. Docker digests carry no release timestamp, so digest updates use
  `minimumReleaseAgeBehaviour: timestamp-optional`: under the default the cooldown could
  never elapse and the base image was held forever.
- **Minor, patch and digest updates automerge** once CI is green, so the gate on what
  ships is the suite in `ci.yml`, not a human review. Majors stay manual. Lockfile
  maintenance is on and automerges too, so transitive dependencies are refreshed even
  when no direct dependency moves.
- **TypeScript majors are held**, matching the `typescript-eslint` peer range explained
  in the [quickstart](../quickstart.md).

The root `package.json` carries `overrides` forcing `glob` and `minimatch` onto patched
majors: `@fastify/static`, `eslint` and `typescript-eslint` still pin the vulnerable
ones, so neither Renovate nor lockfile maintenance can lift them. Drop the overrides
once upstream moves.

Actions are grouped into one `chore(deps)` PR because they never ship inside the image,
so there is nothing to release; npm bumps do ship, which is what the `chore:` profile in
`cog.toml` is for.

Every workflow job starts with `step-security/harden-runner` in **audit** mode, which
records each job's outbound calls so a dependency that starts talking to a new host
becomes visible. Audit and not block, on purpose: the community tier's block mode was
bypassable over DNS-over-HTTPS and DNS-over-TCP before v2.16.0, and GitHub's own hosts
vary between runs, so a static allowlist fails on infrastructure rather than on an
attack. `zizmor` lints the workflow files themselves in `github-actions.yml`.

## Building the image locally

Note `.dockerignore` needs
`**/`-prefixed patterns: a bare `*.tsbuildinfo` matches only the context root, so
nested build info once reached the image while `dist/` was excluded, and
`tsc --build` then reported every project "up to date" against output that was not
there. CI could never catch that - a fresh checkout has no build info.
