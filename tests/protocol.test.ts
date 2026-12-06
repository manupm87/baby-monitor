import { expect, test } from 'vitest'
import vectors from '../docs/protocol-vectors.json'
import { isAllowedCandidate, isLocal, keyFromLink, normalize, open } from '../scripts/protocol/reference'
import { buildVectors } from '../scripts/protocol/vectors'

// docs/protocol-vectors.json is what the iOS kit and the Android core check. It must be exactly what the
// reference produces: after changing the reference, `npm run protocol:vectors`.

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16))
const text = (b: Uint8Array) => new TextDecoder().decode(b)

test('the vectors file is what the reference writes', async () => {
  expect(JSON.parse(JSON.stringify(await buildVectors()))).toEqual(vectors)
})

test('every sealed vector opens back to its plaintext', async () => {
  for (const s of vectors.sealed) {
    expect(text(await open(bytes(s.key), BigInt(s.counter), bytes(s.sealed)))).toBe(s.plaintext)
    expect(s.frame.slice(8)).toBe(s.sealed)
    expect(parseInt(s.frame.slice(0, 8), 16)).toBe(s.sealed.length / 2)
  }
})

test('a tampered or misplaced message does not open', async () => {
  const s = vectors.sealed[0]
  const tampered = bytes(s.sealed)
  tampered[0] ^= 1
  await expect(open(bytes(s.key), 0n, tampered)).rejects.toThrow()
  await expect(open(bytes(s.key), 1n, bytes(s.sealed))).rejects.toThrow()
  await expect(open(bytes(vectors.sessionKeys[0].cameraToViewer), 0n, bytes(s.sealed))).rejects.toThrow()
})

test('links, messages and local addresses read as the vectors say', () => {
  for (const l of vectors.links.valid) expect(keyFromLink(l.text)).toEqual(bytes(l.key))
  for (const l of vectors.links.invalid) expect(keyFromLink(l)).toBeNull()
  for (const m of vectors.messages) expect(normalize(m)).toBe(m)
  for (const a of vectors.localAddresses.local) expect(isLocal(a)).toBe(true)
  for (const a of vectors.localAddresses.notLocal) expect(isLocal(a)).toBe(false)
  for (const c of vectors.candidates) expect(isAllowedCandidate(c.sdp)).toBe(c.allowed)
})
