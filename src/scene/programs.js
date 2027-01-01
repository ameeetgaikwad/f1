import * as T from 'three'

// Three waits for a shader program the first time it draws with it, so a scene
// that links as it draws freezes the page once per program. Ask for them all
// together and the browser links them in parallel, away from this thread.
const box = new T.BoxGeometry()
const lens = new T.PerspectiveCamera()

// Programs for a texture and for the canvas differ. A null target is the canvas.
export function startLinking(renderer, scene, camera, target) {
  const previous = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  renderer.compile(scene, camera)
  renderer.setRenderTarget(previous)
}

// Without KHR_parallel_shader_compile every program reports ready at once, and
// its first draw waits for it as usual.
export async function programsLinked(renderer) {
  const gl = renderer.getContext()
  while (!gl.isContextLost() && renderer.info.programs.some((program) => !program.isReady()))
    await new Promise((done) => setTimeout(done, 10))
}

// Three filters the sky and every reflection with four programs of its own.
// Start them before the textures arrive. Its generator only has public methods
// for two of them, so let it run through its passes without drawing. If those
// passes are ever renamed, the programs link on first use again.
export function linkReflectionFilters(renderer, target) {
  const generator = new T.PMREMGenerator(renderer)
  generator._renderCube = (_, lod, material) =>
    startLinking(renderer, new T.Mesh(box, material), lens, target)
  const sky = new T.Texture({ width: 1024, height: 512 })
  sky.mapping = T.EquirectangularReflectionMapping
  generator.fromEquirectangular(sky)
  generator.fromCubemap(new T.CubeTexture())
}

// The shadow pass swaps every caster's material for a depth material. Match the
// three kinds of caster at Sepang: plain, cut out by its texture, and instanced.
export function linkShadows(renderer, lights, map, target) {
  const casters = new T.Scene().add(...lights.map((light) => light.clone()))
  const depth = (options) => new T.MeshDepthMaterial({ side: T.DoubleSide, ...options })
  casters.add(
    new T.Mesh(box, depth()),
    new T.Mesh(box, depth({ map, alphaTest: 0.5 })),
    new T.InstancedMesh(box, depth({ map }), 1),
  )
  startLinking(renderer, casters, lens, target)
}
