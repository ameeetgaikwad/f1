// Inspect the production output, including imports that are only fetched on demand.
import assert from 'node:assert/strict'
import { build } from 'vite'

const { output } = await build({ build: { write: false }, logLevel: 'error' })
const chunks = output.filter((item) => item.type === 'chunk')
const lookup = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))

function graph(road) {
  const seen = new Set()
  function visit(chunk) {
    if (seen.has(chunk)) return
    seen.add(chunk)
    for (const name of [...chunk.imports, ...chunk.dynamicImports]) visit(lookup.get(name))
  }
  for (const chunk of chunks) {
    if (chunk.isEntry && (chunk.name === 'trackday') === road) visit(chunk)
  }
  const modules = [...seen].flatMap((chunk) => Object.keys(chunk.modules))
  assert.ok(modules.length)
  for (const path of modules) assert.doesNotMatch(path, /\/tests\//)
  console.log(road ? 'Track Day' : 'Public', seen.size, 'chunks,', modules.length, 'modules')
  return { modules, chunks: seen }
}

const gp = graph(false)
assert.ok(gp.modules.some((path) => path.endsWith('/src/main.js')))
for (const path of gp.modules) assert.doesNotMatch(path, /\/trackday\//)
for (const chunk of gp.chunks) assert.ok(!/track\s*day/i.test(chunk.code), chunk.fileName)

const road = graph(true)
assert.ok(road.modules.some((path) => path.endsWith('/src/trackday/race.js')))
for (const path of road.modules)
  assert.doesNotMatch(
    path,
    /\/src\/(race\/|sim\/|car\/|main\.js|audio\/|scene\/scene|net\/(link|driver-name))/,
  )
for (const chunk of road.chunks) assert.ok(!/rgp1-|\/api\//.test(chunk.code), chunk.fileName)
