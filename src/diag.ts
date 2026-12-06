// Diagnostics: which ICE candidate pair was selected and whether the video stays on the local network.
// Judged by the candidate type and by the address of the OTHER side (remoteVerdict in lan.ts):
// - lanOnly true: both types are host/prflx and the remote address is visible and local (private,
//   ".local", or in the same /64 as the local one);
// - false: some type is srflx/relay, or the remote address is visible and not local;
// - null ("unverified"): everything else (e.g. the browser hides the remote address).
// A global local address alone (our own IPv6 paired with a ".local") doesn't make it false.

import { remoteVerdict } from './lan'

export type Route = { local: string; remote: string; lanOnly: boolean | null }
// The selected pair, with the addresses the browser shows (null if it hides them).
export type Pair = { local: string; remote: string; localAddress: string | null; remoteAddress: string | null }

type Report = Record<string, unknown>

const LAN_TYPES = ['host', 'prflx']
const WAN_TYPES = ['srflx', 'relay']

// The address the candidate shows (`address`; old Safari uses `ip`), or null if it hides it.
// Chrome puts "0.0.0.0" or "::" in candidates it doesn't reveal: those don't count as visible either.
const HIDDEN = ['', '0.0.0.0', '::']
const addressOf = (c: Report | undefined): string | null => {
  const a = c?.address ?? c?.ip
  return typeof a === 'string' && !HIDDEN.includes(a) ? a : null
}

export function selectedPair(reports: Iterable<Report>): Pair | null {
  const all = [...reports] // it may be a single-use iterator, like stats.values()
  const byId = new Map(all.filter((r) => typeof r.id === 'string').map((r) => [r.id as string, r]))

  const transport = all.find((r) => r.type === 'transport' && typeof r.selectedCandidatePairId === 'string')
  // Safari doesn't always provide the transport report: then the nominated, succeeded pair is used.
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

// The network pill over the video: the key of its text in `T` and its tone.

export function routeBadge(lanOnly: boolean | null): { key: 'network local' | 'network outside' | 'network unverified'; tone: 'ok' | 'alert' | 'muted' } {
  if (lanOnly === true) return { key: 'network local', tone: 'ok' }
  if (lanOnly === false) return { key: 'network outside', tone: 'alert' }
  return { key: 'network unverified', tone: 'muted' }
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
