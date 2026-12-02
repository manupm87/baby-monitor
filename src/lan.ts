// Solo red local: qué direcciones y qué candidatos ICE se pueden ofrecer y aceptar. Puro.
// Privadas: IPv4 10/8, 172.16/12, 192.168/16, 169.254/16 y 127/8; IPv6 fe80::/10, fc00::/7 y ::1;
// y los nombres mDNS acabados en ".local" (los que usa el navegador para no enseñar la IP).
// Todo lo demás no: IPv6 global, IPv4 pública, CGNAT (100.64/10) y la cadena vacía.

function ipv4(addr: string): number[] | null {
  const parts = addr.split('.')
  if (parts.length !== 4) return null
  const bytes = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN))
  return bytes.every((b) => b >= 0 && b <= 255) ? bytes : null
}

// Las 8 piezas de 16 bits de una IPv6, o null si no lo es. Sin la zona (%en0) ni corchetes.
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

// Dos IPv6 en la misma /64 (los primeros 64 bits iguales): el mismo enlace, la misma red de casa.
export function sameLink(a: string, b: string): boolean {
  const x = v6Of(a)
  const y = v6Of(b)
  return !!x && !!y && x.slice(0, 4).every((g, i) => g === y[i])
}

// ¿La ruta va por la red local? Se juzga por la dirección del OTRO lado (`remote`), que es lo que el
// navegador ha alcanzado: privada (o ".local"), o en la misma /64 que la local, es local. Sin
// dirección remota visible no se sabe. La dirección local sola nunca decide: el navegador puede
// emparejar su propia IPv6 global (sin enviarla) con un ".local" del otro lado, y eso no sale de casa.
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

// "candidate:<fundación> <componente> <transporte> <prioridad> <dirección> <puerto> typ <tipo> …",
// con o sin "a=" delante (o sin "candidate:"). Solo `host` con dirección privada.
export function isLanCandidate(candidate: string): boolean {
  const line = candidate.trim().replace(/^a=/, '').replace(/^candidate:/, '')
  const f = line.split(/\s+/)
  return f.length >= 8 && f[6] === 'typ' && f[7] === 'host' && isPrivateAddress(f[4])
}

// Direcciones que son solo un marcador ("sin dirección"): se dejan como están.
const PLACEHOLDER = new Set(['0.0.0.0', '::'])
const keepAddress = (addr: string) => PLACEHOLDER.has(addr) || isPrivateAddress(addr)

// Quita del SDP todo candidato que no sea de la red local, y cambia por 0.0.0.0 la dirección pública
// de las líneas c= (y a=rtcp:, que también la lleva). Lo demás queda igual, byte a byte.
export function filterSdp(sdp: string): string {
  // Cada línea con su final (\r\n o \n); la última puede no tenerlo.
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
