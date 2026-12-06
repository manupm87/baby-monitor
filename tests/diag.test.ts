import { test, expect } from 'vitest'
import { routeBadge, summarizeStats } from '../src/diag'

type Side = { type: string; address?: string; ip?: string }

const pair = (l: Side, r: Side) => [
  { type: 'transport', selectedCandidatePairId: 'P' },
  { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
  { type: 'local-candidate', id: 'L', candidateType: l.type, address: l.address, ip: l.ip },
  { type: 'remote-candidate', id: 'R', candidateType: r.type, address: r.address, ip: r.ip },
]

const LAN_A = '192.168.1.20'
const LAN_B = '192.168.1.30'

test('host/prflx with private addresses is LAN only', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'prflx', address: LAN_B }))).toEqual({
    local: 'host',
    remote: 'prflx',
    lanOnly: true,
  })
})

test('judged by the other side\'s address: if hidden, unknown', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'prflx', address: '' }))!.lanOnly).toBeNull()
  expect(summarizeStats(pair({ type: 'host', ip: LAN_A }, { type: 'host' }))!.lanOnly).toBeNull()
  expect(summarizeStats(pair({ type: 'host' }, { type: 'host', address: 'abc.local' }))!.lanOnly).toBe(true)
  // Old Safari gives `ip` instead of `address`.
  expect(summarizeStats(pair({ type: 'host' }, { type: 'host', ip: LAN_B }))!.lanOnly).toBe(true)
})

const G1 = '2a02:1234:5678:9abc::1'

test('our own global IPv6 is not enough to say it is not local', () => {
  expect(summarizeStats(pair({ type: 'host', address: G1 }, { type: 'host', address: 'abc.local' }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host', address: G1 }, { type: 'prflx' }))!.lanOnly).toBeNull()
  expect(summarizeStats(pair({ type: 'host', address: G1 }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host', address: '83.40.1.2' }, { type: 'prflx' }))!.lanOnly).toBeNull()
})

test('global IPv6 on both sides: local if they share the /64, otherwise not', () => {
  expect(summarizeStats(pair({ type: 'host', address: G1 }, { type: 'prflx', address: '2a02:1234:5678:9abc::2' }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host', address: G1 }, { type: 'prflx', address: '2a02:1234:5678:9abd::2' }))!.lanOnly).toBe(false)
})

test('srflx or relay is not LAN only', () => {
  expect(summarizeStats(pair({ type: 'srflx', address: LAN_A }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'relay' }))!.lanOnly).toBe(false)
})

test('a visible public address on the other side is not LAN only, even if the types are host', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'host', address: '2a02:1234::1' }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'prflx', address: '83.40.1.2' }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'host', address: '100.64.0.1' }))!.lanOnly).toBe(false)
})

test('"0.0.0.0" and "::" (Chrome, unrevealed candidate) count as hidden', () => {
  expect(summarizeStats(pair({ type: 'host', address: '::' }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host', address: '0.0.0.0' }, { type: 'host', address: '::' }))!.lanOnly).toBeNull()
})

test('with no visible address it is unknown', () => {
  expect(summarizeStats(pair({ type: 'host' }, { type: 'prflx', address: '' }))).toEqual({
    local: 'host',
    remote: 'prflx',
    lanOnly: null,
  })
})

test('an unknown type is not taken as good', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'weird', address: LAN_B }))!.lanOnly).toBeNull()
})

test('with no selected pair it returns null', () => {
  expect(summarizeStats([])).toBeNull()
})

test('without a transport report (Safari) it uses the nominated, succeeded pair', () => {
  const reports = [
    { type: 'candidate-pair', id: 'X', localCandidateId: 'L2', remoteCandidateId: 'R2', nominated: false, state: 'succeeded' },
    { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R', nominated: true, state: 'succeeded' },
    { type: 'local-candidate', id: 'L', candidateType: 'host', address: LAN_A },
    { type: 'remote-candidate', id: 'R', candidateType: 'host', address: LAN_B },
    { type: 'local-candidate', id: 'L2', candidateType: 'srflx', address: '83.40.1.2' },
    { type: 'remote-candidate', id: 'R2', candidateType: 'srflx', address: '83.40.1.3' },
  ]
  expect(summarizeStats(reports)).toEqual({ local: 'host', remote: 'host', lanOnly: true })
})

test('the network pill: local network only, outside it, or unverified', () => {
  expect(routeBadge(true)).toEqual({ key: 'network local', tone: 'ok' })
  expect(routeBadge(false)).toEqual({ key: 'network outside', tone: 'alert' })
  expect(routeBadge(null)).toEqual({ key: 'network unverified', tone: 'muted' })
})
