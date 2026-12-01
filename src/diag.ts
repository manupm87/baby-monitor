// Diagnóstico: qué par de candidatos ICE se eligió y si el vídeo va solo por la red local.

export type Route = { local: string; remote: string; lanOnly: boolean }

type Report = Record<string, unknown>

const LAN_TYPES = ['host', 'prflx']

export function summarizeStats(reports: Iterable<Report>): Route | null {
  const all = [...reports] // puede ser un iterador de un solo uso, como stats.values()
  const byId = new Map(all.filter((r) => typeof r.id === 'string').map((r) => [r.id as string, r]))

  const transport = all.find((r) => r.type === 'transport' && typeof r.selectedCandidatePairId === 'string')
  // Safari no siempre da el informe transport: entonces vale el par nominado y con éxito.
  const pair = transport
    ? byId.get(transport.selectedCandidatePairId as string)
    : all.find((r) => r.type === 'candidate-pair' && r.nominated === true && r.state === 'succeeded')
  if (!pair) return null

  const local = byId.get(pair.localCandidateId as string)?.candidateType
  const remote = byId.get(pair.remoteCandidateId as string)?.candidateType
  if (typeof local !== 'string' || typeof remote !== 'string') return null
  return { local, remote, lanOnly: LAN_TYPES.includes(local) && LAN_TYPES.includes(remote) }
}

export async function describeRoute(pc: RTCPeerConnection): Promise<Route | null> {
  try {
    const stats = await pc.getStats()
    return summarizeStats(stats.values() as Iterable<Report>)
  } catch {
    return null
  }
}
