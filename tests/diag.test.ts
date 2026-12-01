import { test, expect } from 'vitest'
import { summarizeStats } from '../src/diag'

const pair = (l: string, r: string) => [
  { type: 'transport', selectedCandidatePairId: 'P' },
  { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
  { type: 'local-candidate', id: 'L', candidateType: l },
  { type: 'remote-candidate', id: 'R', candidateType: r },
]

test('ruta host/prflx es solo LAN', () => {
  expect(summarizeStats(pair('host', 'prflx'))).toEqual({ local: 'host', remote: 'prflx', lanOnly: true })
})

test('srflx o relay no es solo LAN', () => {
  expect(summarizeStats(pair('srflx', 'host'))!.lanOnly).toBe(false)
  expect(summarizeStats(pair('host', 'relay'))!.lanOnly).toBe(false)
})

test('sin par elegido devuelve null', () => {
  expect(summarizeStats([])).toBeNull()
})

test('sin informe transport (Safari) usa el par nominado y con éxito', () => {
  const reports = [
    { type: 'candidate-pair', id: 'X', localCandidateId: 'L2', remoteCandidateId: 'R2', nominated: false, state: 'succeeded' },
    { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R', nominated: true, state: 'succeeded' },
    { type: 'local-candidate', id: 'L', candidateType: 'host' },
    { type: 'remote-candidate', id: 'R', candidateType: 'host' },
    { type: 'local-candidate', id: 'L2', candidateType: 'srflx' },
    { type: 'remote-candidate', id: 'R2', candidateType: 'srflx' },
  ]
  expect(summarizeStats(reports)).toEqual({ local: 'host', remote: 'host', lanOnly: true })
})
