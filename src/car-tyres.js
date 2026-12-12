import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

import { TAU, surface } from './car-geometry.js'
import { texture, tyreAccent } from './car-livery.js'
const { cos, sin } = Math
let sharedMap

// The left half of this atlas is projected along the axle. The right half
// wraps continuously around the tread so the rubber rolls through the patch.
function rubberMap() {
  return texture(1536, (c) => {
    let seed = 13241
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    c.fillStyle = '#1c1c20'
    c.fillRect(0, 0, 2048, 2048)
    c.save()
    c.translate(512, 512)
    function ring(radius, width, colour) {
      c.beginPath()
      c.arc(0, 0, radius, 0, TAU)
      c.strokeStyle = colour
      c.lineWidth = width
      c.stroke()
    }
    // Crown, shoulder, mould parting lines and the slightly rolled bead.
    for (let r = 317; r < 510; r++) {
      const n = 29 + 4 * sin(r / 10) + random() * 9 + 9 * ((r - 418) / 96) ** 4
      const v = Math.round(n)
      ring(r, 1.85, 'rgb(' + v + ',' + v + ',' + (v + 2) + ')')
    }
    ring(481, 2.7, '#494849')
    ring(473, 2.5, '#141516')
    ring(465, 1.3, '#6b6968')
    ring(448, 8, '#fc3039')
    ring(360, 5, '#f6303b')
    ring(355, 3, '#0c0f11')
    ring(349, 2, '#5d5b59')
    ring(343, 4, '#2c2929')
    ring(339, 3, '#545454')
    const crimson = '#ff393e'
    function type(word, angle, size, step, ink, stretch = 1) {
      c.save()
      c.rotate(angle - (step * (word.length - 1)) / 2)
      c.fillStyle = ink
      c.font = 'italic 900 ' + size + 'px Arial,sans-serif'
      c.textAlign = 'center'
      for (const ch of word) {
        c.save()
        c.translate(0, -404)
        c.scale(stretch, 1)
        c.fillText(ch, 0, size * 0.35)
        c.restore()
        c.rotate(step)
      }
      c.restore()
    }
    type('PIRELLI', 0, 78, 0.153, crimson, 1.1)
    type('P ZERO', Math.PI, 81, 0.176, crimson, 1.06)
    type('720     R18', Math.PI / 2, 25, 0.042, '#97938c')
    type('C5   •   SOFT', -Math.PI / 2, 28, 0.05, '#dfded2')
    for (let i = 0; i < 160; i++) {
      c.rotate(TAU / 160)
      c.fillStyle = i % 16 === 0 ? '#7b7a73' : '#111114'
      c.fillRect(-1.75, -482, 3.5, i % 16 === 0 ? 16 : 11)
      c.fillStyle = '#141313'
      c.fillRect(-0.9, -341, 1.8, 16)
      if (i > 96 && i < 113) {
        c.fillStyle = i % 4 ? '#d6d5c6' : '#4c4943'
        c.fillRect(-4, -347, 6, i % 2 ? 7 : 11)
      }
      if (i % 20 === 1) {
        c.fillStyle = '#ceccc3'
        c.fillRect(-3.5, -332, 7, 7)
      }
    }
    // Hollow carbon aero cover with a spun alloy lip, ventilation slots
    // and a captive centre lock. Raised edges are geometry, down to the nut.
    c.fillStyle = '#161a1e'
    c.beginPath()
    c.arc(0, 0, 320, 0, TAU)
    c.fill()
    for (const [r, width, colour] of [
      [319, 6, '#71757b'],
      [314, 6, '#c2c6c5'],
      [307, 5, '#45484d'],
      [301, 4, '#13161b'],
      [294, 4, '#808186'],
      [291, 2, '#b0afb0'],
      [287, 7, '#35373c'],
      [280, 5, '#111316'],
      [251, 52, '#32363b'],
      [246, 46, '#24272b'],
      [213, 2, '#4b4d51'],
      [199, 22, '#2e3138'],
      [172, 4, '#424149'],
      [138, 53, '#252b32'],
      [111, 3, '#4e4e54'],
      [103, 3, '#777473'],
      [93, 16, '#101115'],
      [80, 5, '#727278'],
      [70, 13, '#242729'],
      [60, 8, '#9a8766'],
    ])
      ring(r, width, colour)
    for (let i = 0; i < 36; i++) {
      c.rotate(TAU / 36)
      c.save()
      c.translate(0, -248)
      c.rotate(0.52)
      c.fillStyle = '#52575a'
      c.fillRect(-8, -29, 19, 60)
      c.fillStyle = '#07080b'
      c.fillRect(-7, -27, 15, 56)
      c.fillStyle = '#262a30'
      c.fillRect(-5, -24, 7, 47)
      c.restore()
      if (i % 3 === 0) {
        c.fillStyle = '#aaa8a3'
        c.fillRect(-4, -199, 8, 8)
        c.fillStyle = '#101115'
        c.fillRect(-2, -197, 4, 4)
      }
    }
    for (const [r, col] of [
      [59, '#d4bb8c'],
      [53, '#755530'],
      [47, '#d5ab68'],
      [32, '#3f3832'],
      [28, '#09090d'],
      [12, '#8b7d62'],
    ]) {
      c.beginPath()
      for (let k = 0; k < 6; k++) c.lineTo(r * cos((TAU * k) / 6), r * sin((TAU * k) / 6))
      c.closePath()
      c.fillStyle = col
      c.fill()
    }
    c.restore()

    // Thin circumferential wear bands, scuffed rubber, flecks and mould
    // marks remain continuous from the crown down onto both shoulders.
    for (let i = 1024; i < 2048; i++) {
      const edge = (i - 1536) / 512
      const n = Math.round(44 + random() * 11 + 3 * sin(i * 0.07) - 8 * edge ** 4 + 3 * sin(0.014 * i))
      c.fillStyle = 'rgb(' + n + ',' + n + ',' + (n + 2) + ')'
      c.fillRect(i, 0, 1, 2048)
    }
    for (let i = 0; i < 56000; i++) {
      const x = 1024 + random() * 1024,
        y = random() * 2048
      c.fillStyle = i % 2 ? '#0d0e1290' : '#c3bfb21c'
      c.fillRect(x, y, 0.8 + random() * 4, 1 + random() ** 4 * 67)
    }
    for (let i = 0; i < 3400; i++) {
      const x = 1024 + random() * 1024,
        y = random() * 2048,
        w = 0.7 + random() ** 3 * 4
      c.fillStyle = '#14171ba6'
      c.fillRect(x, y, w, w * 1.9)
      c.fillStyle = '#e8dfc029'
      c.fillRect(x, y, w, 1.5)
    }
    for (const x of [1069, 1124, 1536, 1940, 1994]) {
      c.fillStyle = '#0b0b0d76'
      c.fillRect(x, 0, x === 1536 ? 4 : 2, 2048)
      c.fillStyle = '#a799821f'
      c.fillRect(x - 1, 0, 1, 2048)
    }
    for (let i = 0; i < 6; i++) {
      for (const x of [1264, 1736]) {
        c.beginPath()
        c.arc(x, 74 + (2048 * i) / 6, 7, 0, TAU)
        c.fillStyle = '#151516'
        c.fill()
      }
    }
  })
}

// Lathe separate rings at the tread UV seam. This avoids stretching a whole
// strip of sidewall art across a row of triangles every time a wheel turns.
export function wheelGeometry(detail) {
  const sections = []
  const spokes = detail ? 56 : 24
  const radial = ([x, r], a) => [x, r * sin(a), r * cos(a)]
  function uv([x, r], a) {
    return [0.25 - Math.sign(x) * r * 0.686 * cos(a), 0.75 + r * 0.686 * sin(a)]
  }
  function lathe(points, tread = false, count = spokes) {
    const g = surface(
      points.length - 1,
      count,
      (_, b, i) => radial(points[i], b * TAU),
      (_, b, i) => (tread ? [0.75 + points[i][0] * 1.485, b] : uv(points[i], b * TAU)),
    )
    const normals = g.attributes.normal
    // The first and last vertex share a position, but not the wrap coordinate.
    for (let row = 0; row < points.length; row++) {
      const first = row * (count + 1),
        last = first + count
      const n = new T.Vector3().fromBufferAttribute(normals, first)
      n.add(new T.Vector3().fromBufferAttribute(normals, last)).normalize()
      normals.setXYZ(first, n.x, n.y, n.z)
      normals.setXYZ(last, n.x, n.y, n.z)
    }
    sections.push(g)
  }
  const tread = [
    [-0.158, 0.309],
    [-0.155, 0.333],
    [-0.147, 0.347],
    [-0.128, 0.357],
    [-0.09, 0.36],
    [0.09, 0.36],
    [0.126, 0.357],
    [0.146, 0.347],
    [0.155, 0.332],
    [0.158, 0.309],
  ]
  lathe(detail ? tread : tread.filter((_, i) => ![2, 4, 5, 7].includes(i)), true)
  lathe([[-0.148, 0], [-0.15, 0.218], [-0.164, 0.255], tread[0]])
  const face = [
    tread.at(-1),
    [0.164, 0.28],
    [0.163, 0.261],
    [0.157, 0.246],
    [0.153, 0.235],
    [0.157, 0.23],
    [0.155, 0.222],
    [0.15, 0.219],
    [0.142, 0.213],
    [0.143, 0.196],
    [0.139, 0.154],
    [0.143, 0.143],
    [0.145, 0.121],
    [0.147, 0.083],
    [0.15, 0.073],
    [0.138, 0.063],
    [0.122, 0.058],
    [0.121, 0.039],
    [0.125, 0],
  ]
  lathe(detail ? face : face.filter((_, i) => [0, 2, 5, 8, 11, 14, 16, 18].includes(i)))
  if (detail) {
    lathe(
      [
        [0.122, 0.042],
        [0.158, 0.042],
        [0.168, 0.036],
        [0.168, 0.019],
        [0.144, 0.019],
        [0.143, 0],
      ],
      false,
      12,
    )
    // Sculpted turbine relief catches moving highlights around the cover.
    for (let i = 0; i < 12; i++) {
      const start = (i * TAU) / 12
      const blade = (u, v) => {
        const r = 0.077 + u * 0.119
        const a = start + 0.42 * u + v * (0.34 - 0.095 * u)
        const x = 0.145 - 0.003 * u + 0.005 * sin(v * Math.PI) * sin(u * Math.PI)
        return [x, r * sin(a), r * cos(a)]
      }
      sections.push(
        surface(4, 3, blade, (u, v) => {
          const [, y, z] = blade(u, v)
          return [0.25 - z * 0.686, 0.75 + y * 0.686]
        }),
      )
    }
  }
  return mergeGeometries(sections)
}

// Heat and wear use the same individual corners as the handling model.
// All four wheels still draw in a single instanced call.
export function wheelMaterial(detail, color) {
  sharedMap ??= rubberMap()
  sharedMap.wrapT = T.RepeatWrapping
  const mat = new T.MeshStandardMaterial({
    map: sharedMap,
    side: T.DoubleSide,
    roughness: 0.66,
    envMapIntensity: 0.65,
  })
  if (!detail) return mat
  const state = {
    wear: { value: new T.Vector4() },
    heat: { value: 0 },
    failure: { value: new T.Vector4() },
    motion: { value: new T.Vector4() },
    mark: { value: new T.Vector4() },
    burn: { value: new T.Vector4(0, 0, 0, 0) },
    accent: { value: new T.Color(tyreAccent(color)) },
  }
  mat.userData.state = state
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.treadWear = state.wear
    shader.uniforms.pressureLoss = state.failure
    shader.uniforms.brakeEnergy = state.heat
    shader.uniforms.rollBlur = state.motion
    shader.uniforms.flatSpot = state.mark
    shader.uniforms.abrasion = state.burn
    shader.uniforms.shoulderInk = state.accent
    shader.vertexShader =
      'uniform vec4 treadWear, pressureLoss, rollBlur, flatSpot, abrasion; varying vec3 tireSurface, tyreExposure;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float radius=length(position.yz);
        tireSurface=vec3(radius,position.x,treadWear[gl_InstanceID]);
        tyreExposure=vec3(rollBlur[gl_InstanceID],flatSpot[gl_InstanceID],abrasion[gl_InstanceID]);
        // Creases advance with the rotating tyre. Restrict the collapse to
        // rubber outside the wheel bead so the aero cover stays circular.
        float leak=pressureLoss[gl_InstanceID];
        if(leak>0. && radius>.238){
          float angle=atan(position.y,position.z);
          float fold=.5+.32*sin(9.*angle)+.18*cos(17.*angle+.7);
          float slack=smoothstep(.238,.316,radius)*leak;
          transformed.yz*=1.-slack*(.018+.056*fold);
          transformed.x+=sign(position.x)*slack*(.004+.011*fold)*smoothstep(.09,.15,abs(position.x));
        }
        // The contact strip flattens against the ground. A puncture lowers
        // the axle and deforms the bottom without crushing the entire rim.
        vec3 up=vec3(instanceMatrix[0].y,instanceMatrix[1].y,instanceMatrix[2].y);
        float ground=instanceMatrix[3].y+dot(up,transformed);
        float patchDepth=max(0.,.004-ground);
        transformed+=up*patchDepth/dot(up,up);
        transformed.x+=sign(position.x)*min(.027,patchDepth*.47)*smoothstep(.06,.15,abs(position.x));
      `,
      )
    shader.fragmentShader =
      'varying vec3 tireSurface, tyreExposure; uniform float brakeEnergy; uniform vec3 shoulderInk;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          // Filter along the true rolling direction. It is longitudinal on
          // the tread and tangential on the cover, zero on a locked wheel.
          vec2 offset=vMapUv-vec2(.25,.75);
          vec2 tangent=vMapUv.x>.5?vec2(0.,1.):6.283185*vec2(-offset.y,offset.x);
          vec2 sweep=tangent*tyreExposure.x*.066;
          diffuseColor*=textureGrad(map,vMapUv,dFdx(vMapUv)+sweep,dFdy(vMapUv));
        `,
        )
        .replace(
          '#include <color_fragment>',
          `
        #include <color_fragment>
        float tyreRadius=tireSurface.x;
        float metal=1.-smoothstep(.228,.235,tyreRadius);
        float tread=smoothstep(.319,.36,tyreRadius);
        float wear=tireSurface.z*tread;
        float wearBand=sin(tireSurface.y*241.)*.07+sin(tireSurface.y*671.)*.09;
        diffuseColor.rgb*=1.+wear*(.44+wearBand*2.)+.25*metal;
        // A narrow, interrupted identification stripe leaves most of the
        // slick bare. Worn edges and mould witness marks turn with the wheel.
        float lateral=abs(tireSurface.y);
        float feather=max(.0006,.55*fwidth(lateral));
        float phase=vMapUv.y*6.283185;
        float stripe=1.-smoothstep(.002,.0045+feather,abs(lateral-.127));
        float shoulder=1.-smoothstep(.001,.0018+feather,abs(lateral-.137));
        float gaps=smoothstep(-.82,-.52,sin(phase*4.+.74*sin(3.*phase)));
        float ink=mix(gaps,.64,tyreExposure.x);
        float coat=(.29+.12*ink)*stripe*ink+.061*shoulder;
        coat*=smoothstep(.331,.349,tyreRadius)*(1.-.84*wear);
        diffuseColor.rgb=mix(diffuseColor.rgb,shoulderInk,coat);
        float spot=abs(fract(vMapUv.y-tyreExposure.y+.5)-.5);
        float flatBand=1.-smoothstep(.009,.037,spot+.013*sin(103.*lateral));
        float scrub=tread*flatBand*tyreExposure.z*(1.-.89*tyreExposure.x);
        diffuseColor.rgb+=scrub*(.082+.035*sin(lateral*318.));
        float disc=(1.-smoothstep(.011,.019,abs(tyreRadius-.172)))*smoothstep(.48,.93,brakeEnergy);
        float vent=1.-smoothstep(.004,.028,diffuseColor.r);
        totalEmissiveRadiance+=vec3(.94,.066,.012)*disc*(.13+.87*vent);
      `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
        #include <roughnessmap_fragment>
        roughnessFactor=mix(.64-.1*tread+wear*.22+scrub*.13,.32,metal);
      `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
        #include <metalnessmap_fragment>
        metalnessFactor=.04+.49*metal;
      `,
        )
  }
  return mat
}
