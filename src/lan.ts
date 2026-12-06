// Local network only: which addresses and which ICE candidates may be offered and accepted. Pure.
// Private: IPv4 10/8, 172.16/12, 192.168/16, 169.254/16 and 127/8; IPv6 fe80::/10, fc00::/7 and ::1;
// and mDNS names ending in ".local" (the ones the browser uses to avoid revealing the IP).
// Nothing else: global IPv6, public IPv4, CGNAT (100.64/10) and the empty string.

function ipv4(addr: string): number[] | null {
  const parts = addr.split('.')
  if (parts.length !== 4) return null
  const bytes = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN))
  return bytes.every((b) => b >= 0 && b <= 255) ? bytes : null
}

// The eight 16-bit groups of an IPv6 address, or null if it isn't one. Without the zone (%en0) or brackets.
function ipv6(addr: string): number[] | null {
  const halves = addr.split('::')
  if (halves.length > 2) return null
  const groups = (s: string) => (s === '' ? [] : s.split(':'))
  const head = groups(halves[0])
  const tail = halves.length === 2 ? groups(halves[1]) : []
  const all = [...head, ...tail]
  if (!all.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  const missing = 8 - all.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const parse = (gs: string[]) => gs.map((g) => parseInt(g, 16))
  return [...parse(head), ...Array<number>(missing).fill(0), ...parse(tail)]
}

const v6Of = (addr: string) => ipv6(addr.trim().toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/%.*$/, ''))

// Two IPv6 addresses in the same /64 (same first 64 bits): the same link, the same home network.
export function sameLink(a: string, b: string): boolean {
  const x = v6Of(a)
  const y = v6Of(b)
  return !!x && !!y && x.slice(0, 4).every((g, i) => g === y[i])
}

// Does the route stay on the local network? Judged by the address of the OTHER side (`remote`), which
// is what the browser has reached: private (or ".local"), or in the same /64 as the local one, is
// local. Without a visible remote address it is unknown. The local address alone never decides: the
// browser may pair its own global IPv6 (without sending it) with a ".local" on the other side, and that
// doesn't leave the home.
export function remoteVerdict(local: string | null, remote: string | null): 'local' | 'outside' | 'unknown' {
  if (remote === null) return 'unknown'
  if (isPrivateAddress(remote)) return 'local'
  if (local !== null && sameLink(local, remote)) return 'local'
  return 'outside'
}

export function isPrivateAddress(addr: string): boolean {
  const a = addr.trim().toLowerCase()
  if (a === '') return false
  if (a.endsWith('.local')) return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/.test(a)
  const v4 = ipv4(a)
  if (v4) {
    const [x, y] = v4
    return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254)
  }
  const v6 = v6Of(a)
  if (!v6) return false
  const first = v6[0]
  if ((first & 0xffc0) === 0xfe80) return true // fe80::/10
  if ((first & 0xfe00) === 0xfc00) return true // fc00::/7
  return v6.slice(0, 7).every((g) => g === 0) && v6[7] === 1 // ::1
}

// "candidate:<foundation> <component> <transport> <priority> <address> <port> typ <type> …",
// with or without a leading "a=" (or without "candidate:"). Only `host` with a private address.
export function isLanCandidate(candidate: string): boolean {
  const line = candidate.trim().replace(/^a=/, '').replace(/^candidate:/, '')
  const f = line.split(/\s+/)
  return f.length >= 8 && f[6] === 'typ' && f[7] === 'host' && isPrivateAddress(f[4])
}

// Addresses that are only a placeholder ("no address"): left as they are.
const PLACEHOLDER = new Set(['0.0.0.0', '::'])
const keepAddress = (addr: string) => PLACEHOLDER.has(addr) || isPrivateAddress(addr)

// Removes from the SDP every candidate that isn't on the local network, and replaces with 0.0.0.0 the
// public address in the c= lines (and a=rtcp:, which carries it too). Everything else stays the same,
// byte for byte.
export function filterSdp(sdp: string): string {
  // Each line with its ending (\r\n or \n); the last one may not have one.

  return (sdp.match(/[^\n]*\n|[^\n]+$/g) ?? [])
    .flatMap((raw) => {
      const end = raw.match(/\r?\n$/)?.[0] ?? ''
      const line = raw.slice(0, raw.length - end.length)
      if (line.startsWith('a=candidate:')) return isLanCandidate(line) ? [raw] : []
      const c = line.match(/^c=IN IP[46] (\S+)$/)
      if (c && !keepAddress(c[1])) return [`c=IN IP4 0.0.0.0${end}`]
      const rtcp = line.match(/^(a=rtcp:\d+) IN IP[46] (\S+)$/)
      if (rtcp && !keepAddress(rtcp[2])) return [`${rtcp[1]} IN IP4 0.0.0.0${end}`]
      return [raw]
    })
    .join('')
}
