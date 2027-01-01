// Same shadows, less work per pixel. Three turns each of its five filter
// samples with its own sin and cos. Turn one precomputed disk instead, and
// read no samples on a face turned from the sun, which its light never reaches.
// A clear coat has its own normal, so it still needs the lookup.
const golden = 2.399963229728653
const disk = Array.from({ length: 5 }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / 5)
  return [r * Math.cos(i * golden), r * Math.sin(i * golden)]
})

const phi = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;'
const sunlit = '( directLight.visible && receiveShadow ) ? getSunShadow('

// This edits three's own shader text. If an upgrade changes it, keep every
// chunk as it was and return false. The unit test fails on the installed version.
export function cheaperShadows(chunks) {
  const { shadowmap_pars_fragment: shadows, lights_fragment_begin: lights } = chunks
  const start = shadows.indexOf('float getShadow( sampler2DShadow')
  const end = shadows.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', start)
  if (start < 0 || end < 0 || lights.split(sunlit).length !== 2) return false
  let body = shadows.slice(start, end)
  const edits = disk.map(([x, y], i) => [
    `vogelDiskSample( ${i}, 5, phi )`,
    `turn * vec2( ${x.toFixed(9)}, ${y.toFixed(9)} )`,
  ])
  edits.push([phi, `${phi}\nfloat c = cos( phi ), s = sin( phi );\nmat2 turn = mat2( c, s, - s, c );`])
  for (const [from, to] of edits) {
    if (body.split(from).length !== 2) return false
    body = body.replace(from, to)
  }
  if (body.includes('vogelDiskSample')) return false
  chunks.shadowmap_pars_fragment = shadows.slice(0, start) + body + shadows.slice(end)
  chunks.lights_fragment_begin = lights.replace(
    sunlit,
    `( directLight.visible && receiveShadow
      #ifndef USE_CLEARCOAT
        && dot( geometryNormal, directLight.direction ) > 0.0
      #endif
    ) ? getSunShadow(`,
  )
  return true
}
