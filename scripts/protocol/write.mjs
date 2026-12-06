// Writes docs/protocol-vectors.json with the reference implementation (vectors.ts).
//
//   npm run protocol:vectors
//
// It's .mjs because the project doesn't have Node's types; Node runs the .ts files by stripping the types,
// so it needs Node 22.18 or later. `npm test` fails if the file and the reference disagree.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildVectors } from './vectors.ts'

const OUT = fileURLToPath(new URL('../../docs/protocol-vectors.json', import.meta.url))

writeFileSync(OUT, JSON.stringify(await buildVectors(), null, 2) + '\n')
console.log(`Wrote ${OUT}`)
