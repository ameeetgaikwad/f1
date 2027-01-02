const pause = () => new Promise((resolve) => setTimeout(resolve, 10))

// Finish the queued shader programs in the background. Reading a program's
// uniforms before the driver has linked it freezes the page, so poll first. A
// browser without parallel compilation reports every program as ready, and a
// driver may never report it. Both then block, one program at a time.
export async function finishPrograms(programs, stopped, limit = 30000) {
  const deadline = performance.now() + limit
  let from = performance.now()
  for (const program of [...programs]) {
    while (!stopped() && programs.includes(program) && !program.isReady() && performance.now() < deadline) {
      await pause()
      from = performance.now()
    }
    if (stopped()) return
    // A seat can leave and take its programs along during the wait.
    if (programs.includes(program)) program.getUniforms()
    if (performance.now() - from > 8) {
      await pause()
      from = performance.now()
    }
  }
}

// Prepare one part of a scene at a time. The environment and lights of the
// scene select the programs, so the result matches its next draw.
export async function compileScene(renderer, scene, camera, stopped) {
  let from = performance.now()
  for (const part of [...scene.children]) {
    if (part.isLight) continue
    renderer.compile(part, camera, scene)
    if (performance.now() - from < 8) continue
    await pause()
    if (stopped()) return
    from = performance.now()
  }
}
