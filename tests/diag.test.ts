import { test, expect } from 'vitest'
import { summarizeStats } from '../src/diag'

type Side = { type: string; address?: string; ip?: string }

const pair = (l: Side, r: Side) => [
  { type: 'transport', selectedCandidatePairId: 'P' },
  { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
  { type: 'local-candidate', id: 'L', candidateType: l.type, address: l.address, ip: l.ip },
  { type: 'remote-candidate', id: 'R', candidateType: r.type, address: r.address, ip: r.ip },
]

const LAN_A = '192.168.1.20'
const LAN_B = '192.168.1.30'

test('host/prflx con direcciones privadas es solo LAN', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'prflx', address: LAN_B }))).toEqual({
    local: 'host',
    remote: 'prflx',
    lanOnly: true,
  })
})

test('basta una dirección privada visible si la otra está oculta', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'prflx', address: '' }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host' }, { type: 'host', address: 'abc.local' }))!.lanOnly).toBe(true)
  // Safari antiguo da `ip` en vez de `address`.
  expect(summarizeStats(pair({ type: 'host', ip: LAN_A }, { type: 'host' }))!.lanOnly).toBe(true)
})

test('srflx o relay no es solo LAN', () => {
  expect(summarizeStats(pair({ type: 'srflx', address: LAN_A }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'relay' }))!.lanOnly).toBe(false)
})

test('una dirección pública visible no es solo LAN, aunque los tipos sean host', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'host', address: '2a02:1234::1' }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: '83.40.1.2' }, { type: 'prflx' }))!.lanOnly).toBe(false)
  expect(summarizeStats(pair({ type: 'host', address: '100.64.0.1' }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(false)
})

test('"0.0.0.0" y "::" (Chrome, candidato sin enseñar) cuentan como ocultas', () => {
  expect(summarizeStats(pair({ type: 'host', address: '::' }, { type: 'host', address: LAN_B }))!.lanOnly).toBe(true)
  expect(summarizeStats(pair({ type: 'host', address: '0.0.0.0' }, { type: 'host', address: '::' }))!.lanOnly).toBeNull()
})

test('sin ninguna dirección visible no se sabe', () => {
  expect(summarizeStats(pair({ type: 'host' }, { type: 'prflx', address: '' }))).toEqual({
    local: 'host',
    remote: 'prflx',
    lanOnly: null,
  })
})

test('un tipo desconocido no se da por bueno', () => {
  expect(summarizeStats(pair({ type: 'host', address: LAN_A }, { type: 'raro', address: LAN_B }))!.lanOnly).toBeNull()
})

test('sin par elegido devuelve null', () => {
  expect(summarizeStats([])).toBeNull()
})

test('sin informe transport (Safari) usa el par nominado y con éxito', () => {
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
