import { test, expect } from 'vitest'
import { filterSdp, isLanCandidate, isPrivateAddress, remoteVerdict, sameLink } from '../src/lan'

test.each([
  ['10.0.0.1', true],
  ['10.255.255.255', true],
  ['9.255.255.255', false],
  ['11.0.0.1', false],
  ['172.15.0.1', false],
  ['172.16.0.1', true],
  ['172.31.255.255', true],
  ['172.32.0.1', false],
  ['192.168.1.20', true],
  ['192.167.1.20', false],
  ['192.169.1.20', false],
  ['169.254.3.4', true],
  ['169.253.3.4', false],
  ['127.0.0.1', true],
  ['100.64.0.1', false], // CGNAT: no es la red de casa
  ['100.127.255.254', false],
  ['8.8.8.8', false],
  ['0.0.0.0', false],
  ['256.1.1.1', false],
  ['192.168.1', false],
  ['192.168.1.1.1', false],
  ['fe80::1', true],
  ['FE80::abcd:1234', true],
  ['febf::1', true],
  ['fec0::1', false], // fuera de fe80::/10
  ['fe80::1%en0', true],
  ['fc00::1', true],
  ['fd12:3456:789a::1', true],
  ['fe00::1', false],
  ['::1', true],
  ['0:0:0:0:0:0:0:1', true],
  ['::2', false],
  ['::', false],
  ['2a02:1234:5678::1', false], // IPv6 global
  ['2001:db8::1', false],
  ['[fe80::1]', true],
  ['::ffff:192.168.1.1', false], // IPv4 dentro de IPv6: por prudencia, no
  ['abc.local', true],
  ['0b6c8d3e-1234-4c3a-9d2e-1f2a3b4c5d6e.local', true],
  ['ABC.LOCAL', true],
  ['.local', false],
  ['local', false],
  ['example.com', false],
  ['localhost', false],
  ['', false],
  ['fe80::zz', false],
  ['1:2:3:4:5:6:7:8:9', false],
])('isPrivateAddress(%j) = %j', (addr, expected) => {
  expect(isPrivateAddress(addr)).toBe(expected)
})

const cand = (addr: string, typ: string, extra = '') =>
  `candidate:842163049 1 udp 1677729535 ${addr} 54321 typ ${typ}${extra} generation 0 ufrag abcd network-cost 999`

test('candidato host con dirección privada: sí, con o sin prefijo', () => {
  expect(isLanCandidate(cand('192.168.1.20', 'host'))).toBe(true)
  expect(isLanCandidate(`a=${cand('192.168.1.20', 'host')}`)).toBe(true)
  expect(isLanCandidate(cand('192.168.1.20', 'host').slice('candidate:'.length))).toBe(true)
  expect(isLanCandidate(cand('abc.local', 'host'))).toBe(true)
  expect(isLanCandidate(cand('fd12::1', 'host'))).toBe(true)
  expect(isLanCandidate(`a=${cand('10.0.0.2', 'host')}\r`)).toBe(true)
  expect(isLanCandidate('candidate:1 1 tcp 1518280447 192.168.1.20 9 typ host tcptype active generation 0')).toBe(true)
})

test('candidato host con dirección pública: no', () => {
  expect(isLanCandidate(cand('2a02:1234::1', 'host'))).toBe(false)
  expect(isLanCandidate(cand('83.40.1.2', 'host'))).toBe(false)
  expect(isLanCandidate(cand('100.64.0.1', 'host'))).toBe(false)
})

test('srflx, relay y prflx se rechazan aunque la dirección sea privada', () => {
  for (const typ of ['srflx', 'relay', 'prflx'])
    expect(isLanCandidate(cand('192.168.1.20', typ, ' raddr 0.0.0.0 rport 0'))).toBe(false)
})

test('líneas que no son candidatos: no', () => {
  expect(isLanCandidate('')).toBe(false)
  expect(isLanCandidate('a=end-of-candidates')).toBe(false)
  expect(isLanCandidate('candidate:1 1 udp 2 192.168.1.20 9 host')).toBe(false) // sin "typ"
  expect(isLanCandidate('candidate:1 1 udp 2 192.168.1.20')).toBe(false)
})

const SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0 1',
  'm=audio 54321 UDP/TLS/RTP/SAVPF 111',
  'c=IN IP6 2a02:1234:5678::1',
  'a=rtcp:9 IN IP4 0.0.0.0',
  `a=${cand('192.168.1.20', 'host')}`,
  `a=${cand('2a02:1234:5678::1', 'host')}`,
  `a=${cand('83.40.1.2', 'srflx', ' raddr 192.168.1.20 rport 54321')}`,
  `a=${cand('abc.local', 'host')}`,
  'a=ice-ufrag:abcd',
  'a=fingerprint:sha-256 AA:BB',
  'm=video 54321 UDP/TLS/RTP/SAVPF 96',
  'c=IN IP4 83.40.1.2',
  'a=rtcp:54321 IN IP4 83.40.1.2',
  `a=${cand('10.0.0.5', 'host')}`,
  `a=${cand('10.0.0.5', 'relay', ' raddr 10.0.0.5 rport 1')}`,
  'c=IN IP4 192.168.1.20',
  'a=end-of-candidates',
  '',
]

test('filterSdp quita los candidatos que no son de la red local y las direcciones públicas', () => {
  const out = filterSdp(SDP.join('\r\n'))
  expect(out).toBe(
    [
      'v=0',
      'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
      's=-',
      't=0 0',
      'a=group:BUNDLE 0 1',
      'm=audio 54321 UDP/TLS/RTP/SAVPF 111',
      'c=IN IP4 0.0.0.0',
      'a=rtcp:9 IN IP4 0.0.0.0',
      `a=${cand('192.168.1.20', 'host')}`,
      `a=${cand('abc.local', 'host')}`,
      'a=ice-ufrag:abcd',
      'a=fingerprint:sha-256 AA:BB',
      'm=video 54321 UDP/TLS/RTP/SAVPF 96',
      'c=IN IP4 0.0.0.0',
      'a=rtcp:54321 IN IP4 0.0.0.0',
      `a=${cand('10.0.0.5', 'host')}`,
      'c=IN IP4 192.168.1.20',
      'a=end-of-candidates',
      '',
    ].join('\r\n'),
  )
})

test('filterSdp conserva los finales de línea \\n y no toca un SDP ya limpio', () => {
  const clean = ['v=0', 'c=IN IP4 0.0.0.0', 'c=IN IP6 ::', `a=${cand('192.168.1.20', 'host')}`, 'a=mid:0'].join('\n')
  expect(filterSdp(clean)).toBe(clean)
  expect(filterSdp(clean + '\n')).toBe(clean + '\n')
  const mixed = `v=0\r\na=${cand('8.8.8.8', 'host')}\na=mid:0\r\n`
  expect(filterSdp(mixed)).toBe('v=0\r\na=mid:0\r\n')
  expect(filterSdp('')).toBe('')
})

test.each([
  ['2a02:1234:5678:9abc::1', '2a02:1234:5678:9abc:aaaa:bbbb:cccc:dddd', true],
  ['2A02:1234:5678:9ABC::1', '[2a02:1234:5678:9abc::2]', true], // mayúsculas y corchetes
  ['2a02:1234:5678:9abc::1%en0', '2a02:1234:5678:9abc:0:0:0:2', true], // zona
  ['2a02:1234:5678:0::1', '2a02:1234:5678::2', true], // la misma /64 escrita comprimida
  ['2a02:1234:5678:9abc::1', '2a02:1234:5678:9abd::1', false], // solo comparten 48 bits
  ['2a02:1234:5678:9abc::1', '2a03:1234:5678:9abc::1', false],
  ['192.168.1.20', '192.168.1.30', false], // IPv4: no aplica
  ['2a02:1234:5678:9abc::1', '192.168.1.30', false],
  ['', '', false],
  ['2a02:1234:5678:9abc::1', '', false],
  ['abc.local', 'abc.local', false],
])('sameLink(%j, %j) = %j', (a, b, expected) => {
  expect(sameLink(a, b)).toBe(expected)
  expect(sameLink(b, a)).toBe(expected)
})

test('remoteVerdict: se juzga por la dirección del otro lado', () => {
  const G1 = '2a02:1234:5678:9abc::1'
  expect(remoteVerdict(G1, 'abc.local')).toBe('local') // la propia IPv6 global con un .local al otro lado
  expect(remoteVerdict(G1, '2a02:1234:5678:9abc::2')).toBe('local') // misma /64
  expect(remoteVerdict(G1, '2a02:1234:5678:ffff::2')).toBe('outside')
  expect(remoteVerdict(G1, '192.168.1.30')).toBe('local')
  expect(remoteVerdict('192.168.1.20', '83.40.1.2')).toBe('outside')
  expect(remoteVerdict(null, '83.40.1.2')).toBe('outside')
  expect(remoteVerdict(null, '2a02:1234:5678:9abc::2')).toBe('outside') // sin la local no se puede ver el enlace
  expect(remoteVerdict(G1, null)).toBe('unknown')
  expect(remoteVerdict('83.40.1.2', null)).toBe('unknown') // la local sola nunca decide
})
