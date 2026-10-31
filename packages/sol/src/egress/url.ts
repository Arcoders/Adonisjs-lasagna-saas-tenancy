import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/**
 * How the resolvers below ask DNS. Injectable so that WHAT WAS ASKED is
 * observable, which is the only way this file's most expensive bug class can be
 * tested at all.
 *
 * The class: the resolvers normalise a hostname before resolving it, and a
 * normalisation that is right for comparing names is wrong for asking DNS.
 * Stripping the root label before `getaddrinfo` turns an absolute FQDN into a
 * search-list-relative query, which inside a cluster reaches a different machine.
 * That was written, reviewed and caught before it was ever committed; what makes
 * it worth a seam is what happened next. The source-scan guard written to stop it
 * recurring was defeated by a one-word mutation, because the scan proved the call
 * site says `.resolve` and nothing proved `.resolve` still meant anything
 * different from `.match`.
 *
 * A default parameter rather than a mutable module seam, so production has no
 * switch to flip and no global to poison. `safeFetch` never forwards a
 * caller-supplied resolver into these, and an architectural guard pins that: the
 * injection point is reachable only by importing the resolver directly.
 */
export type HostResolver = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>

/**
 * Reject URLs that would let a caller pivot the package's outbound fetcher
 * (webhook delivery, OIDC discovery) at internal infrastructure.
 *
 * Rules:
 *   - scheme MUST be `https:` (no http/file/gopher/ftp/data)
 *   - the host MUST NOT be (or resolve, syntactically, to) loopback,
 *     link-local, RFC 1918 / ULA private ranges, CGN, multicast/reserved, or
 *     a cloud-metadata IP, checked for IPv4, IPv6, and IPv4-mapped IPv6 in
 *     ANY notation (`net.isIP` canonicalises the literal first)
 *   - the host MUST NOT be an ambiguous numeric encoding of an IP (a bare
 *     decimal `2130706433`, hex `0x7f000001`, octal, or short `127.1` form),
 *     since `getaddrinfo` would still resolve those to an address
 *
 * Returns `null` if the input is acceptable, or a stable error code if it is
 * rejected. Callers attach the code to a 400 response.
 *
 * Lives in core (not the admin surface) because both the admin controllers and
 * `SsoService` (OIDC discovery) rely on it; keeping it here avoids a
 * core-to-admin import.
 *
 * NOTE: this is a SYNTACTIC check on the host as written. A hostname that
 * *resolves* to a private IP (DNS rebinding / split-horizon) passes here. For
 * the server-side fetch paths use {@link validateResolvedHostIsPublic}, which
 * also resolves DNS and classifies every returned address.
 */
export function validateExternalHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return 'url_required'
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return 'url_invalid'
  }
  if (u.protocol !== 'https:') return 'url_must_be_https'
  // Judging only; nothing here resolves. See HostForms.
  const host = hostForms(u.hostname).match

  // By-name denials first, so `0.0.0.0` reads as loopback (not reserved) and
  // the metadata hostnames are blocked even though they aren't IP literals.
  if (host === 'localhost' || host === '0.0.0.0') return 'url_blocks_loopback'
  if (host === 'metadata.google.internal' || host === 'metadata') return 'url_blocks_metadata'

  const literal = classifyIpLiteral(host)
  if (literal !== 'not-an-ip') return literal

  // Not a canonical IP literal. Reject hosts that are an ambiguous numeric IP
  // encoding (decimal / hex / octal / short form): every dot-separated label
  // is numeric, so `getaddrinfo` would still turn it into an address and the
  // range checks above would never have run.
  if (looksLikeNumericIp(host)) return 'url_ambiguous_host'

  return null
}

/**
 * Defense-in-depth on top of {@link validateExternalHttpsUrl}: run the
 * syntactic check, then resolve the hostname and reject if ANY resolved
 * address falls in a blocked range. This catches the common SSRF bypass where
 * an attacker-controlled name (`evil.example`) resolves to a private/metadata
 * IP (e.g. `169.254.169.254`).
 *
 * Residual risk: this does not pin the resolved IP for the subsequent fetch, so
 * a name that rebinds between this check and the actual connection can still
 * slip through (TOCTOU). Pair it with network-level egress controls for a hard
 * boundary. When resolution itself fails we return `null` (allow): the
 * syntactic guard already passed and the fetch will fail on its own; we don't
 * fail closed on a transient DNS hiccup.
 */
export async function validateResolvedHostIsPublic(
  value: unknown,
  resolveHost: HostResolver = lookup
): Promise<string | null> {
  const staticError = validateExternalHttpsUrl(value)
  if (staticError) return staticError

  const host = hostForms(new URL(value as string).hostname)
  // Literal IPs were already classified robustly by the syntactic check; if we
  // got here they are genuinely public, so there is nothing for DNS to add.
  if (isIP(host.match) !== 0) return null

  let addresses: Array<{ address: string }>
  try {
    addresses = await resolveHost(host.resolve, { all: true })
  } catch {
    return null
  }
  for (const { address } of addresses) {
    const err = classifyIpLiteral(address.toLowerCase())
    if (err !== 'not-an-ip' && err !== null) return err
  }
  return null
}

/**
 * A validated, pinned HTTPS target: the parsed URL plus the single resolved
 * address the caller must connect to. {@link safeFetch} pins this address for the
 * connection (custom `lookup`) while keeping the Host header and TLS SNI on the
 * original hostname, so a name that rebinds AFTER this check can never be
 * reached. This closes the DNS-rebinding TOCTOU window that
 * {@link validateResolvedHostIsPublic} only documents.
 */
export interface PinnedHttpsTarget {
  url: URL
  hostname: string
  address: string
  family: number
  /**
   * Every validated address for this host, on both resolving paths.
   *
   * Pinning a single arbitrary record is wrong for a name that answers on several,
   * and it broke the flagship case: on a dual-stack machine `localhost` answers
   * `::1` first, while Ollama, vLLM and TGI bind `127.0.0.1` only, so the
   * documented `http://localhost:11434` was pinned to an address nothing was
   * listening on and reported to the operator as an SSRF block. A public name is
   * no different in kind: `www.google.com` answers with eight records, all eight
   * were classified, and seven used to be discarded.
   *
   * Handing the whole validated set to the connection costs nothing in safety:
   * every member passed the same check, so the socket still cannot reach an
   * address we did not validate. It is the SET that is pinned, not one member of
   * it. Absent only for a literal IP, where the address IS the set.
   */
  addresses?: ReadonlyArray<{ address: string; family: number }>
}

/**
 * Resolve `value` to ONE validated public address for a pinned HTTPS fetch.
 * Runs the syntactic guard, then (for a hostname) resolves DNS exactly once and
 * rejects if ANY resolved address falls in a blocked range. Returns the first
 * address to pin, or a stable error code string.
 *
 * Fail-closed by construction: a syntactic rejection, a blocked address, or a
 * DNS-resolution failure all return an error code (no address), so the caller
 * never connects on a name it could not fully validate. The single resolution is
 * the one the connection pins, so there is no second lookup to rebind between.
 */
export async function resolvePinnedHttpsTarget(
  value: unknown,
  resolveHost: HostResolver = lookup
): Promise<PinnedHttpsTarget | string> {
  const staticError = validateExternalHttpsUrl(value)
  if (staticError) return staticError

  const url = new URL(value as string)
  const host = hostForms(url.hostname)

  // A literal IP already passed the robust syntactic classification above; pin it.
  const fam = isIP(host.match)
  if (fam !== 0) return { url, hostname: url.hostname, address: host.match, family: fam }

  let addresses: Array<{ address: string; family: number }>
  try {
    addresses = await resolveHost(host.resolve, { all: true })
  } catch {
    return 'url_dns_failure' // cannot pin what we cannot resolve: fail closed
  }
  for (const a of addresses) {
    const err = classifyIpLiteral(a.address.toLowerCase())
    // A record we cannot classify is a record we cannot validate, and this
    // function's whole contract is that it never returns an address it did not
    // fully check. `getaddrinfo` only ever answers with addresses, so this is
    // unreachable through node:dns; it is here because the internal resolver
    // already fails closed on the identical input and two sibling guards that
    // disagree about the same record is how the next hole gets argued into place.
    if (err === 'not-an-ip') return 'url_dns_failure'
    if (err !== null) return err // a blocked address among the records
  }
  const target = addresses[0]
  if (!target) return 'url_dns_failure'
  // Every record was just classified, so every record is safe to connect to, and
  // handing back only the first threw away seven of the eight a name like
  // `www.google.com` answers with. The set is what gets pinned; keeping one
  // member of it made a dead first record look like an outage.
  return {
    url,
    hostname: url.hostname,
    address: target.address,
    family: target.family,
    addresses,
  }
}

/**
 * The address classes a caller may declare as its own internal infrastructure.
 *
 * Loopback and the private ranges (RFC 1918 and IPv6 ULA), and deliberately
 * nothing else. The tempting rule is "anything the public check rejects", and it
 * is wrong in one specific and expensive way: `169.254.169.254` is link-local, so
 * "not public" would hand out the cloud metadata endpoint, which is the single
 * address every SSRF exploit is aiming at. CGN (100.64/10) is a carrier's
 * network rather than yours, and the reserved and IPv6 transition ranges are not
 * places anything is served from. None of them is where a model server lives, so
 * none of them is admitted.
 */
const INTERNAL_ADDRESS_CODES: ReadonlySet<string> = new Set([
  'url_blocks_loopback',
  'url_blocks_private',
])

/**
 * Cloud metadata endpoints that sit INSIDE the ranges above, and therefore have
 * to be named individually.
 *
 * There is exactly one, and finding it cost an adversarial review: AWS serves
 * instance metadata over IPv6 at `fd00:ec2::254`, which is inside `fc00::/7`, so
 * a rule that admits ULA admits the single address every SSRF exploit is aiming
 * at. The IPv4 endpoint (`169.254.169.254`, shared by AWS, Azure, GCP and
 * DigitalOcean) is link-local and already excluded, Alibaba's `100.100.100.200`
 * is CGN and already excluded, and GCP's `metadata.google.internal` is refused by
 * name. This one is the gap, and it is a published constant rather than a guess.
 *
 * A prefix would be broader than the fact: AWS documents the address, not a
 * reserved block, and refusing an operator's legitimately-allocated ULA because
 * it shares 32 bits with this one would be inventing a rule nobody published.
 */
const METADATA_ADDRESSES: ReadonlySet<string> = new Set(['fd00:ec2::254'])

/** Canonical form of an IPv6 literal, so `fd00:ec2:0:0:0:0:0:254` and `fd00:ec2::254` compare equal. */
function canonicalIpv6(host: string): string | undefined {
  const hextets = ipv6Hextets(host)
  if (!hextets) return undefined
  return hextets.map((h) => h.toString(16)).join(':')
}

/** True iff `host` is a published cloud-metadata address, in any spelling. */
function isMetadataAddress(host: string): boolean {
  const bare = hostForms(host).match
  if (METADATA_ADDRESSES.has(bare)) return true
  const canonical = canonicalIpv6(bare)
  if (canonical === undefined) return false
  for (const known of METADATA_ADDRESSES) {
    if (canonicalIpv6(known) === canonical) return true
  }
  return false
}

/**
 * True iff `host` is an IP literal this process may treat as its own network:
 * loopback or a private range, and not a metadata endpoint hiding in one.
 *
 * Exported because a caller that validates configuration at BOOT needs the same
 * answer this module gives at call time, and computing it twice is how the two
 * end up disagreeing. Answers `false` for a hostname: whether a name is internal
 * is a DNS question, and {@link resolvePinnedInternalTarget} is what asks it.
 */
export function isInternalAddressLiteral(host: string): boolean {
  if (isMetadataAddress(host)) return false
  const classified = classifyIpLiteral(hostForms(host).match)
  return typeof classified === 'string' && INTERNAL_ADDRESS_CODES.has(classified)
}

/**
 * True iff EVERY resolved record is an address we may treat as internal.
 *
 * Split out from the resolver so it can be tested without a DNS seam, because it
 * is the split-horizon defense and it had no test: a name that answers with one
 * private and one public address is a name we do not understand well enough to
 * send an API key to, and narrowing this to "the first record" passed the entire
 * suite. An empty list is NOT internal, so a lookup that returns nothing fails
 * closed rather than vacuously true.
 */
export function allAddressesInternal(addresses: ReadonlyArray<{ address: string }>): boolean {
  if (addresses.length === 0) return false
  return addresses.every((a) => isInternalAddressLiteral(a.address))
}

/**
 * Resolve `value` to ONE validated INTERNAL address to pin, for a destination the
 * operator declared as infrastructure they run.
 *
 * The mirror image of {@link resolvePinnedHttpsTarget}: same single resolution,
 * same pin, same fail-closed posture, and the range requirement inverted. Where
 * that one demands a public address, this one demands loopback or private, and
 * that inversion is the whole security argument. An operator who declares an
 * origin that turns out to be publicly routable has not described their own
 * network, and the honest answer is a refusal rather than a plaintext request
 * carrying an API key across the internet.
 *
 * It follows that a public HTTPS endpoint never needs declaring, which is the
 * property that keeps the feature from becoming a general-purpose way around the
 * pin: there is nothing to gain by declaring something that already works.
 *
 * `http:` is admitted, which the public path never does. Cleartext to an address
 * that cannot leave the local network is a different proposition from cleartext
 * to the internet. The kernel's `allowLoopback` hatch admits it too, on a caller
 * flag rather than on this judgement, so this is the only place the distinction
 * is DECIDED but not the only place plain HTTP goes out.
 */
export async function resolvePinnedInternalTarget(
  value: unknown,
  resolveHost: HostResolver = lookup
): Promise<PinnedHttpsTarget | string> {
  if (typeof value !== 'string' || value.length === 0) return 'url_required'
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'url_invalid'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'url_must_be_http_or_https'

  const host = hostForms(url.hostname)

  // By name and first. Both of these resolve INTO the link-local range, and a
  // name is how they are actually reached; classifying the resolved address
  // would also stop them, but only after a lookup that says out loud what we
  // were about to ask for.
  if (host.match === 'metadata.google.internal' || host.match === 'metadata') {
    return 'url_blocks_metadata'
  }
  // A wildcard bind address is something you listen on, never something you dial.
  if (host.match === '0.0.0.0') return 'url_not_internal'

  const fam = isIP(host.match)
  if (fam !== 0) {
    if (!isInternalAddressLiteral(host.match)) return 'url_not_internal'
    return { url, hostname: url.hostname, address: host.match, family: fam }
  }

  // Same reasoning as the public path: `getaddrinfo` turns `0x7f000001` into an
  // address that the literal branch above never classified, so an ambiguous
  // numeric encoding is refused rather than resolved.
  if (looksLikeNumericIp(host.match)) return 'url_ambiguous_host'

  let addresses: Array<{ address: string; family: number }>
  try {
    addresses = await resolveHost(host.resolve, { all: true })
  } catch {
    return 'url_dns_failure' // cannot pin what we cannot resolve: fail closed
  }
  // EVERY record, not merely the one we would have pinned. See allAddressesInternal.
  if (!allAddressesInternal(addresses)) {
    return addresses.length === 0 ? 'url_dns_failure' : 'url_not_internal'
  }
  const first = addresses[0]!
  // The whole validated set rides along, so the connection may fall through to a
  // sibling record when the first one is not listening. Every member passed the
  // same check, so this widens which of OUR addresses can be reached and not
  // which addresses can be.
  return {
    url,
    hostname: url.hostname,
    address: first.address,
    family: first.family,
    addresses,
  }
}

/**
 * True iff `value` is a syntactic loopback URL (localhost / 127.0.0.0/8 / ::1 /
 * an IPv4-mapped IPv6 loopback). Scopes the webhook delivery escape hatch: even
 * when an operator opts into delivering to otherwise-blocked targets, only
 * loopback is exempted. Private (RFC 1918) and cloud-metadata ranges stay
 * blocked. A hostname that merely *resolves* to loopback is NOT matched here (it
 * still fails the resolving guard), so the exemption can't be abused via DNS
 * rebinding.
 */
export function isLoopbackUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false
  let u: URL
  try {
    u = new URL(value)
  } catch {
    return false
  }
  const host = hostForms(u.hostname).match
  if (host === 'localhost') return true
  return classifyIpLiteral(host) === 'url_blocks_loopback'
}

/**
 * The two forms of a host this module needs, computed together because the whole
 * bug class here is using one where the other belongs.
 *
 * `match` is for judging: the by-name denials (`localhost`, `metadata`,
 * `metadata.google.internal`, `0.0.0.0`) and the IP-literal classification.
 * `resolve` is the name handed to `getaddrinfo`. They differ by the root label,
 * and the difference is not cosmetic in either direction.
 *
 * `match` must drop it. `localhost.` and `localhost` are the same name to a
 * resolver, so a comparison against the bare spelling is one character away from
 * being walked past, and there are five such comparisons across this file.
 *
 * `resolve` must keep it, because the root label is what makes a name ABSOLUTE.
 * glibc and musl both suppress the search list entirely for a name that ends in a
 * dot; a name without one, carrying fewer dots than `ndots`, is tried against
 * every search suffix FIRST and only then on its own. So the two spellings ask
 * different questions inside a container whose `/etc/resolv.conf` carries
 * `search <ns>.svc.cluster.local ...` and `options ndots:5`:
 *
 * ```
 *   hooks.partner.example.   asked once, exactly as written  -> the real receiver
 *   hooks.partner.example    asked as ...<ns>.svc.cluster.local first -> whatever
 *                            the cluster answers with
 * ```
 *
 * An operator who writes the dot is asking for the first behaviour on purpose.
 * Stripping it before the lookup silently buys the second, which an adversarial
 * pass demonstrated end to end: the delivery resolved to an in-cluster `10.96.0.42`
 * and was then refused as private. Same exposure for an OIDC issuer or a Vault
 * address written with the root dot.
 *
 * Brackets come off both. Node's URL parser keeps them on IPv6 literals
 * (`new URL('https://[::1]/').hostname === '[::1]'`), and an opaque `[::1]` slips
 * straight through the IPv6 range checks.
 */
export interface HostForms {
  /** Lower-cased, brackets removed, root label REMOVED. For comparison only. */
  readonly match: string
  /** Lower-cased, brackets removed, root label INTACT. This is what DNS is asked. */
  readonly resolve: string
}

/**
 * Exported so both forms can be asserted against each other. A guard that only
 * reads the call site proves the resolvers SAY `.resolve`, and stays green when
 * `.resolve` is quietly redefined to equal `.match`, which is the whole defect.
 */
export function hostForms(hostname: string): HostForms {
  const lower = hostname.toLowerCase()
  const bare = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower
  const match = bare.length > 1 && bare.endsWith('.') ? bare.slice(0, -1) : bare
  return { match, resolve: bare }
}

/**
 * Classify a host that is a canonical IP literal (IPv4, IPv6, or IPv4-mapped
 * IPv6 in any notation) against the blocked ranges. Returns a stable error
 * code when blocked, `null` when it is a normal public address, or the sentinel
 * `'not-an-ip'` when the host is not a canonical IP literal at all (a hostname).
 * `net.isIP` does the canonicalisation, so `::ffff:7f00:1`, `::ffff:127.0.0.1`,
 * and `127.0.0.1` all classify identically.
 */
function classifyIpLiteral(host: string): string | null | 'not-an-ip' {
  const fam = isIP(host)
  if (fam === 4) return classifyIpv4(host)
  if (fam === 6) return classifyIpv6(host)
  return 'not-an-ip'
}

function classifyIpv4(host: string): string | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  // host is already a valid IPv4 per net.isIP, so the match always succeeds.
  if (!m) return 'url_invalid_ipv4'
  return classifyIpv4Octets([Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])])
}

// Only the first two octets decide every range we block; the full quad is
// passed so future ranges (e.g. a /24) can extend this without a signature
// change.
type Ipv4Octets = readonly [number, number, number, number]
type Ipv6Hextets = readonly [number, number, number, number, number, number, number, number]

function classifyIpv4Octets(octets: Ipv4Octets): string | null {
  const [a, b] = octets
  if (a === 127) return 'url_blocks_loopback'
  if (a === 10) return 'url_blocks_private'
  if (a === 169 && b === 254) return 'url_blocks_link_local' // includes 169.254.169.254 (AWS metadata)
  if (a === 172 && b >= 16 && b <= 31) return 'url_blocks_private'
  if (a === 192 && b === 168) return 'url_blocks_private'
  if (a === 100 && b >= 64 && b <= 127) return 'url_blocks_cgn'
  if (a === 0) return 'url_blocks_reserved'
  if (a >= 224) return 'url_blocks_reserved' // 224/4 multicast, 240/4 reserved, 255.255.255.255 broadcast
  return null
}

function classifyIpv6(host: string): string | null {
  const h = ipv6Hextets(host)
  if (!h) return 'url_invalid_ipv6' // unreachable: net.isIP already validated it
  // ::1 loopback
  if (h.slice(0, 7).every((x) => x === 0) && h[7] === 1) return 'url_blocks_loopback'
  // :: unspecified
  if (h.every((x) => x === 0)) return 'url_blocks_reserved'
  // IPv4-mapped (::ffff:0:0/96) and the deprecated IPv4-compatible (::a.b.c.d):
  // classify the embedded v4 so a mapped private/loopback address can't slip
  // through in hex (::ffff:7f00:1) or dotted (::ffff:127.0.0.1) form.
  const firstFiveZero = h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0
  if (firstFiveZero && h[5] === 0xffff) return classifyEmbeddedV4(h[6], h[7])
  if (firstFiveZero && h[5] === 0 && (h[6] !== 0 || h[7] !== 0))
    return classifyEmbeddedV4(h[6], h[7])
  // ULA fc00::/7
  if (h[0] >= 0xfc00 && h[0] <= 0xfdff) return 'url_blocks_private'
  // link-local fe80::/10 (fe80..febf)
  if (h[0] >= 0xfe80 && h[0] <= 0xfebf) return 'url_blocks_link_local'
  // IPv6 transition prefixes embed an IPv4 the host's NAT64/6to4/Teredo gateway
  // routes to, including private (RFC 1918) and cloud-metadata (169.254.x)
  // addresses that would otherwise bypass the IPv4 blocklist. On an IPv6-only
  // egress with NAT64 (standard on AWS/GCP/Azure), `64:ff9b::a9fe:a9fe` reaches
  // 169.254.169.254. A real webhook or OIDC target uses the public IPv4 or
  // hostname directly, so deny the whole transition space rather than trust the
  // embedded address.
  if (isTransitionV6(h)) return 'url_blocks_reserved'
  return null
}

/**
 * True for an IPv6 transition-address prefix that tunnels an IPv4 destination:
 * NAT64 well-known `64:ff9b::/96`, 6to4 `2002::/16`, or Teredo `2001:0000::/32`.
 */
function isTransitionV6(h: Ipv6Hextets): boolean {
  // NAT64 well-known prefix 64:ff9b::/96 (last 32 bits carry the IPv4).
  if (h[0] === 0x0064 && h[1] === 0xff9b && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
    return true
  }
  // 6to4 2002::/16 (IPv4 in h[1]:h[2]).
  if (h[0] === 0x2002) return true
  // Teredo 2001:0000::/32.
  if (h[0] === 0x2001 && h[1] === 0x0000) return true
  return false
}

function classifyEmbeddedV4(h6: number, h7: number): string | null {
  return classifyIpv4Octets([(h6 >> 8) & 0xff, h6 & 0xff, (h7 >> 8) & 0xff, h7 & 0xff])
}

/**
 * Expand a (net.isIP-valid) IPv6 literal into its 8 numeric hextets, folding a
 * trailing dotted-v4 tail (`::ffff:1.2.3.4`) into two hextets. Returns null on
 * anything malformed, but callers only invoke this after `net.isIP === 6`.
 */
function ipv6Hextets(host: string): Ipv6Hextets | null {
  let s = host
  const lastColon = s.lastIndexOf(':')
  const tail = s.slice(lastColon + 1)
  const v4 = tail.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const o = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])] as [
      number,
      number,
      number,
      number,
    ]
    if (o.some((n) => n > 255)) return null
    const h7 = ((o[0] << 8) | o[1]).toString(16)
    const h8 = ((o[2] << 8) | o[3]).toString(16)
    s = `${s.slice(0, lastColon + 1)}${h7}:${h8}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  let hextets: string[]
  if (halves.length === 2) {
    const back = halves[1] ? halves[1].split(':') : []
    const missing = 8 - head.length - back.length
    if (missing < 0) return null
    hextets = [...head, ...Array<string>(missing).fill('0'), ...back]
  } else {
    hextets = head
  }
  if (hextets.length !== 8) return null
  const nums = hextets.map((x) => (x === '' ? 0 : Number.parseInt(x, 16)))
  if (nums.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) return null
  return nums as unknown as Ipv6Hextets
}

/**
 * True when every dot-separated label of `host` is purely numeric (decimal or
 * `0x`-hex), i.e. the host is an ambiguous numeric IP encoding rather than a
 * real hostname. `getaddrinfo` would still resolve `2130706433`, `0x7f000001`,
 * `0177.0.0.1`, and `127.1` to an address, so we reject them up front.
 */
function looksLikeNumericIp(host: string): boolean {
  if (host.length === 0) return false
  return host.split('.').every((label) => /^(0x[0-9a-f]+|\d+)$/i.test(label))
}
