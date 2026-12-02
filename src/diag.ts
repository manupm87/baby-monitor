// Diagnóstico: qué par de candidatos ICE se eligió y si el vídeo va solo por la red local.
// Se juzga por el tipo de candidato y también por la dirección:
// - lanOnly true: los dos tipos son host/prflx, al menos un lado enseña una dirección privada y
//   ninguna dirección visible es de fuera;
// - false: algún tipo es srflx/relay, o alguna dirección visible no es privada;
// - null ("sin comprobar"): lo demás (p. ej. el navegador oculta las dos direcciones).

import { isPrivateAddress } from './lan'

export type Route = { local: string; remote: string; lanOnly: boolean | null }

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

export function summarizeStats(reports: Iterable<Report>): Route | null {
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

  const visible = [addressOf(localCandidate), addressOf(remoteCandidate)].filter((a): a is string => a !== null)
  const types = [local, remote]
  let lanOnly: boolean | null = null
  if (types.some((t) => WAN_TYPES.includes(t)) || visible.some((a) => !isPrivateAddress(a))) lanOnly = false
  else if (types.every((t) => LAN_TYPES.includes(t)) && visible.length > 0) lanOnly = true
  return { local, remote, lanOnly }
}

export async function describeRoute(pc: RTCPeerConnection): Promise<Route | null> {
  try {
    const stats = await pc.getStats()
    return summarizeStats(stats.values() as Iterable<Report>)
  } catch {
    return null
  }
}
