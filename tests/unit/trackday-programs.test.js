import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compileScene, finishPrograms } from '../../src/trackday/programs.js'

const never = () => false
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The driver finishes each program at the given time. Uniforms read earlier would block.
function program(ready, log = []) {
  const from = performance.now()
  const done = () => performance.now() - from >= ready
  return { isReady: done, getUniforms: () => log.push(done()), log }
}

test('Uniforms are read only once the driver has linked each program, without blocking the page', async () => {
  const log = []
  const programs = [program(60, log), program(0, log), program(30, log)]
  let beats = 0
  const beat = setInterval(() => beats++, 5)
  await finishPrograms(programs, never)
  clearInterval(beat)
  assert.deepEqual(log, [true, true, true])
  assert.ok(beats >= 4)
})

test('Without parallel compilation the page gets a turn between blocking programs', async () => {
  let turns = 0
  const seen = []
  const beat = setInterval(() => turns++, 1)
  const block = {
    isReady: () => true,
    getUniforms() {
      seen.push(turns)
      const until = performance.now() + 15
      while (performance.now() < until);
    },
  }
  await finishPrograms([block, { ...block }, { ...block }], never)
  clearInterval(beat)
  assert.equal(seen.length, 3)
  assert.ok(seen[0] < seen[1] && seen[1] < seen[2])
})

test('A program that left with its seat is skipped', async () => {
  const gone = program(Infinity)
  const programs = [gone, program(0)]
  const finished = finishPrograms(programs, never)
  await wait(15)
  programs.shift()
  await finished
  assert.deepEqual(gone.log, [])
  assert.deepEqual(programs[0].log, [true])
})

test('A driver that never reports completion ends the wait at the limit', async () => {
  const stuck = program(Infinity)
  await finishPrograms([stuck, stuck], never, 40)
  assert.deepEqual(stuck.log, [false, false])
})

test('A lost or closed renderer stops the wait', async () => {
  const stuck = program(Infinity)
  let stopped = false
  const finished = finishPrograms([stuck], () => stopped)
  await wait(15)
  stopped = true
  await finished
  assert.deepEqual(stuck.log, [])
})

test('Every part compiles for its own scene, except lights, which would count twice', async () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera()
  const parts = [new T.Mesh(), new T.Group(), new T.Mesh()]
  scene.add(new T.HemisphereLight(), parts[0], new T.DirectionalLight(), ...parts.slice(1))
  const calls = []
  const renderer = {
    compile(...args) {
      calls.push(args)
      const until = performance.now() + 10
      while (performance.now() < until);
    },
  }
  await compileScene(renderer, scene, camera, never)
  assert.deepEqual(
    calls,
    parts.map((part) => [part, camera, scene]),
  )
  calls.length = 0
  await compileScene(renderer, scene, camera, () => calls.length === 1)
  assert.equal(calls.length, 1)
})
