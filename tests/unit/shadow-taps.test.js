import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ShaderChunk } from 'three'
import { cheaperShadows } from '../../src/scene/shadow-taps.js'

const copy = () => ({ ...ShaderChunk })
const pcf = (chunks) => {
  const text = chunks.shadowmap_pars_fragment
  const start = text.indexOf('float getShadow( sampler2DShadow')
  return text.slice(start, text.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', start))
}

// If this fails after a three.js upgrade, compare getShadow and the sun lights
// loop with src/scene/shadow-taps.js. Until then the game uses three's shader.
test('The installed three.js still has the shadow text the patch replaces', () => {
  const chunks = copy()
  assert.equal(cheaperShadows(chunks), true)
  const body = pcf(chunks)
  assert.ok(!body.includes('vogelDiskSample'))
  assert.equal(body.match(/turn \* vec2\(/g).length, 5)
  assert.equal(body.match(/\bcos\(/g).length, 1)
  assert.equal(body.match(/\bsin\(/g).length, 1)
  assert.match(
    chunks.lights_fragment_begin,
    /receiveShadow\s+#ifndef USE_CLEARCOAT\s+&& dot\( geometryNormal, directLight.direction \) > 0.0\s+#endif\s+\) \? getSunShadow\(/,
  )
  const changed = Object.keys(chunks).filter((name) => chunks[name] !== ShaderChunk[name])
  assert.deepEqual(changed.sort(), ['lights_fragment_begin', 'shadowmap_pars_fragment'])
})

test('The rotated disk lands on the same five samples as three.js', () => {
  const chunks = copy()
  cheaperShadows(chunks)
  const disk = [...pcf(chunks).matchAll(/turn \* vec2\( (\S+), (\S+) \)/g)].map((m) => [+m[1], +m[2]])
  for (let phi = 0; phi < 2 * Math.PI; phi += 0.01) {
    const c = Math.cos(phi),
      s = Math.sin(phi)
    for (const [i, [x, y]] of disk.entries()) {
      const r = Math.sqrt((i + 0.5) / 5),
        theta = i * 2.399963229728653 + phi
      assert.ok(Math.abs(c * x - s * y - r * Math.cos(theta)) < 1e-8)
      assert.ok(Math.abs(s * x + c * y - r * Math.sin(theta)) < 1e-8)
    }
  }
})

test('Unfamiliar shader text leaves every chunk as it was', () => {
  const edits = [
    ['shadowmap_pars_fragment', 'vogelDiskSample( 3, 5, phi )', 'vogelDiskSample( 3, 8, phi )'],
    ['shadowmap_pars_fragment', 'float getShadow( sampler2DShadow', 'float getShadow( highp sampler2DShadow'],
    ['shadowmap_pars_fragment', 'interleavedGradientNoise( gl_FragCoord.xy ) * PI2', 'blueNoise() * PI2'],
    ['shadowmap_pars_fragment', 'SHADOWMAP_TYPE_VSM', 'SHADOWMAP_TYPE_SOFT'],
    ['lights_fragment_begin', 'receiveShadow ) ? getSunShadow(', 'receivesShadow ) ? getSunShadow('],
  ]
  for (const [name, from, to] of edits) {
    const chunks = copy()
    chunks[name] = chunks[name].replaceAll(from, to)
    assert.notEqual(chunks[name], ShaderChunk[name])
    const before = { ...chunks }
    assert.equal(cheaperShadows(chunks), false)
    assert.deepEqual(chunks, before)
  }
  // A second call finds nothing left to replace.
  const chunks = copy()
  cheaperShadows(chunks)
  const once = { ...chunks }
  assert.equal(cheaperShadows(chunks), false)
  assert.deepEqual(chunks, once)
})
