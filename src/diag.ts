// Diagnóstico: qué par de candidatos ICE se eligió y si el vídeo va solo por la red local.
// Se juzga por el tipo de candidato y por la dirección del OTRO lado (remoteVerdict en lan.ts):
// - lanOnly true: los dos tipos son host/prflx y la dirección remota se ve y es local (privada,
//   ".local", o en la misma /64 que la local);
// - false: algún tipo es srflx/relay, o la dirección remota se ve y no es local;
// - null ("sin comprobar"): lo demás (p. ej. el navegador oculta la dirección remota).
// Una dirección local global sola (la IPv6 propia emparejada con un ".local") no lo hace false.

import { remoteVerdict } from './lan'

export type Route = { local: string; remote: string; lanOnly: boolean | null }
// El par elegido, con las direcciones que el navegador enseña (null si las oculta).
export type Pair = { local: string; remote: string; localAddress: string | null; remoteAddress: string | null }

type Report = Record<string, unknown>

const LAN_TYPES = ['host', 'prflx']
const WAN_TYPES = ['srflx', 'relay']

// La dirección que enseña el candidato (`address`; Safari antiguo usa `ip`), o null si la oculta.
// Chrome pone "0.0.0.0" o "::" en candidatos que no enseña: tampoco cuentan como visibles.
const HIDDEN = ['', '0.0.0.0', '::']
const addressOf = (c: Report | undefined): string | null => {
  const a = c?.address ?? c?.ip
  return typeof a === 'string' && !HIDDEN.includes(a) ? a : null
}

export function selectedPair(reports: Iterable<Report>): Pair | null {
  const all = [...reports] // puede ser un iterador de un solo uso, como stats.values()
  const byId = new Map(all.filter((r) => typeof r.id === 'string').map((r) => [r.id as string, r]))

  const transport = all.find((r) => r.type === 'transport' && typeof r.selectedCandidatePairId === 'string')
  // Safari no siempre da el informe transport: entonces vale el par nominado y con éxito.
  const pair = transport
    ? byId.get(transport.selectedCandidatePairId as string)
    : all.find((r) => r.type === 'candidate-pair' && r.nominated === true && r.state === 'succeeded')
  if (!pair) return null

  const localCandidate = byId.get(pair.localCandidateId as string)
  const remoteCandidate = byId.get(pair.remoteCandidateId as string)
  const local = localCandidate?.candidateType
  const remote = remoteCandidate?.candidateType
  if (typeof local !== 'string' || typeof remote !== 'string') return null
  return { local, remote, localAddress: addressOf(localCandidate), remoteAddress: addressOf(remoteCandidate) }
}

export function summarizeStats(reports: Iterable<Report>): Route | null {
  const pair = selectedPair(reports)
  if (!pair) return null
  const { local, remote } = pair
  const types = [local, remote]
  const verdict = remoteVerdict(pair.localAddress, pair.remoteAddress)
  let lanOnly: boolean | null = null
  if (types.some((t) => WAN_TYPES.includes(t)) || verdict === 'outside') lanOnly = false
  else if (types.every((t) => LAN_TYPES.includes(t)) && verdict === 'local') lanOnly = true
  return { local, remote, lanOnly }
}

// La píldora de red sobre el vídeo: la clave de su texto en `T` y su tono.
export function routeBadge(lanOnly: boolean | null): { key: 'red local' | 'red fuera' | 'red sin comprobar'; tone: 'ok' | 'alert' | 'muted' } {
  if (lanOnly === true) return { key: 'red local', tone: 'ok' }
  if (lanOnly === false) return { key: 'red fuera', tone: 'alert' }
  return { key: 'red sin comprobar', tone: 'muted' }
}

async function statsOf(pc: RTCPeerConnection): Promise<Iterable<Report> | null> {
  try {
    const stats = await pc.getStats()
    return stats.values() as Iterable<Report>
  } catch {
    return null
  }
}

export async function describeRoute(pc: RTCPeerConnection): Promise<Route | null> {
  const reports = await statsOf(pc)
  return reports ? summarizeStats(reports) : null
}

export async function describePair(pc: RTCPeerConnection): Promise<Pair | null> {
  const reports = await statsOf(pc)
  return reports ? selectedPair(reports) : null
}
