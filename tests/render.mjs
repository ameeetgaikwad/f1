// Reproducible camera and crash coverage against a local dev server. The
// browser test intercepts only its own entry module, with no production hooks.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const base = process.env.URL || 'http://localhost:5173'
const out = process.env.OUT || 'test-results/views'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
})
try {
  const page = await browser.newPage({
    viewport: { width: +process.env.W || 1152, height: +process.env.H || 648 },
    deviceScaleFactor: +process.env.DPR || 1,
    hasTouch: !!process.env.TOUCH,
  })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text().slice(-1000))
    }
  })
  // Expose static meshes inside this intercepted test page only. The
  // production module never returns the scene or the WebGL renderer.
  await page.route('**/src/scene.js*', async (r) => {
    const response = await r.fetch()
    const source = (await response.text()).replace(
      /return\s*\{\s*draw,?\s*}/,
      'return {draw,scene,renderer,player,camera}',
    )
    await r.fulfill({ response, body: source })
  })
  await page.route('**/src/main.js*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `
    import {makeScene} from '/src/scene.js'
    import {makeCar,gearInfo} from '/src/sim.js'
    import {sample,LENGTH} from '/src/track.js'
    import {strike} from '/src/damage.js'
    import {grid,entry} from '/src/roster.js'
    import {race} from '/src/race.js'
    import '/src/style.css'
    document.querySelector('#app').innerHTML = ''
    const canvas=document.getElementById('world')
    const scene=await makeScene(canvas)
    const state=race(grid([entry('p')],true),1)
    let now=0
    window.testWorld={scene,sample,LENGTH}
    window.frame=async ({s,d,look,seat,fov,pillar,angle,driver,kind,hits,speed,steps,menu,elapsed,hdg})=>{
      const car=state.cars[0]
      Object.assign(car,makeCar(0),{driver,s,d,v:speed,gear:gearInfo(speed).gear,slip:0,hdg,steer:0,start:'away'})
      if(kind==='pits'){
        car.inPits=true
        car.pitTotal=7.65
        car.pitService=elapsed==null ? 0 : Math.max(0,7.65-elapsed)
        car.pitServed=elapsed>=7.65
        if(car.pitService) car.damage[0]=car.damage[1]=1
      }
      if(kind==='grid'){
        state.cars.forEach((c,i)=>Object.assign(c,makeCar(i)))
      }
      if(kind==='bend')Object.assign(car,{steer:0.075,ax:-13,ay:18,brake:0.75,brakeHeat:0.75})
      if(kind==='gravel')Object.assign(car,{d:-35,surface:'gravel',rough:1,hdg:-.56})
      if(kind==='lock')Object.assign(car,{brake:1,ax:-20,skid:1,lockup:1,wheelSlip:[-1,-1,0,0]})
      const cars=kind==='grid'?state.cars:[car]
      if(kind==='teammate') {
        car.inPits=true
        const rival={...makeCar(1),i:1,driver:1,s:36,d:25.5,inPits:true,pitTotal:2.65,pitService:1.42}
        cars.push(rival)
      }
      scene.draw({driver,car:menu?null:car,cars,look:0,seat,fov,pillar,dt:0,time:now,angleOffset:angle})
      for(let i=0;i<steps;i++) {
        const dt=1/60
        if (i===1 && hits) for (const hit of hits) strike(car,...hit)
        if(kind==='drive'||kind==='lock'||kind==='bend')car.s+=car.v*dt
        scene.draw({driver,car:menu?null:car,cars,look,seat,fov,pillar,dt,time:now,lights:kind==='grid'?5:0,angleOffset:angle})
        now+=dt
      }
      return canvas.toDataURL('image/jpeg',0.945).split(',')[1]
    }
    window.benchmark = async (frames,kind) => {
      const car=state.cars[0]
      const start=performance.now()
      for(let i=0;i<frames;i++){
        await new Promise(requestAnimationFrame)
        state.cars.forEach((c,j)=>Object.assign(c,makeCar(j),{s: -58+0.82*i+7*j,v:49,start:'away'}))
        scene.draw({driver:0,car,cars:kind==='solo'?[car]:state.cars,dt:1/60,time:i/60,lights:0})
      }
      return Math.round(frames*1000/(performance.now()-start))
    }
  `,
    }),
  )
  await page.goto(base)
  await page.waitForFunction(() => window.frame !== undefined)
  const views = {
    menu: { menu: true },
    side: { menu: true, angle: -0.78 },
    rear: { menu: true, angle: -1.62 },
    silver: { menu: true, driver: 2 },
    grid: { kind: 'grid' },
    cockpit: {},
    glance: { kind: 'grid', look: 1, steps: 20 },
    glanceLeft: { kind: 'grid', look: -1, steps: 20 },
    raised: { seat: 0.023, fov: 7 },
    pillar: { pillar: 1, kind: 'grid' },
    faded: { pillar: 0, kind: 'grid' },
    hidden: { pillar: -1, kind: 'grid' },
    low: { seat: -0.023, fov: -7 },
    turn1: { s: 269 },
    turn2: { s: 445 },
    fast: { s: 640 },
    crest: { s: 1224 },
    esses: { s: 1590 },
    sweeping: { s: 2147 },
    hairpin: { s: 2840 },
    rise: { s: 3130 },
    downhill: { s: 3370 },
    exit: { s: 3913 },
    straight: { s: 4470 },
    hibiscus: { s: 4678 },
    final: { s: 4878 },
    pit: { s: -307 },
    pitIn: { s: -553, d: 8, hdg: 0.135 },
    lane: { s: -479, d: 17, hdg: 0.054 },
    gate: { s: -453, d: 18.7 },
    garage: { s: -312, d: 18.7, kind: 'pits' },
    stop: { s: 22, d: 21, hdg: 0.21, kind: 'pits' },
    jack: { s: 36, d: 25.5, kind: 'pits', elapsed: 0.43 },
    transfer: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.05 },
    nut: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.82 },
    wing: { s: 36, d: 25.5, kind: 'pits', elapsed: 4 },
    jackside: { s: 36, d: 25.5, kind: 'pits', elapsed: 1.08, look: 1, steps: 17 },
    teammate: { s: 21, d: 18.7, kind: 'teammate', look: 0.26, steps: 14 },
    release: { s: 36, d: 25.5, kind: 'pits', elapsed: 7.74 },
    pitOut: { s: 132, d: 18.7, kind: 'pits' },
    merge: { s: 185, d: 15.1, hdg: -0.13 },
    newT1: { s: 210, d: 1.5 },
    gravel: { s: 339, speed: 26, kind: 'gravel', steps: 18 },
    damage: { hits: [[11, 1, 1]], steps: 16 },
    rearHit: { hits: [[13, -1, -1]], steps: 13 },
    spin: { s: 2530, hits: [[21, 1, 1]], speed: 11, steps: 8 },
    flat: { s: 55, hits: [[9, -1, 0]], steps: 35 },
    lock: { s: 90, speed: 33, kind: 'lock', steps: 15 },
    drive: { s: 200, speed: 61, kind: 'drive', steps: 16 },
    bend: { s: 2025, speed: 27, kind: 'bend', steps: 12 },
  }
  for (const key of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(views)) {
    if (key === 'clearance') {
      const report = await page.evaluate(checkStaticScene)
      console.log(JSON.stringify(report))
      assert.equal(report.clashes.length, 0)
      continue
    }
    if (key === 'performance') {
      for (const kind of ['solo', 'grid'])
        console.log(kind, await page.evaluate((k) => window.benchmark(65, k), kind), 'fps')
      continue
    }
    const [s, look, driver, angle, d] = key.split(',').map(Number)
    const params = {
      s: 0,
      d: 0,
      hdg: 0,
      look: 0,
      driver: 0,
      angle: 0,
      kind: 'static',
      speed: 0,
      steps: 3,
      ...(views[key] || {
        s,
        d: d || 0,
        look: look || 0,
        driver: driver || 0,
        angle: angle || 0,
        menu: s === -1,
      }),
    }
    const body = await page.evaluate((params) => window.frame(params), params)
    fs.writeFileSync(out + '/' + key + '.jpg', Buffer.from(body, 'base64'))
    console.log(key)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

// Put half-metre stations in 16 m bins. Inspect the *rendered* meshes
// against the drivable corridor, including scenery from distant stations.
function checkStaticScene() {
  const { scene: world, sample, LENGTH } = window.testWorld
  const { scene, player } = world
  const bins = new Map()
  const key = (x, z) => Math.floor(x / 16) * 1000 + Math.floor(z / 16)
  for (let s = 0; s < LENGTH; s += 0.5) {
    const p = sample(s)
    const k = key(p.x, p.z)
    if (!bins.has(k)) bins.set(k, [])
    bins.get(k).push({ ...p, s })
  }
  let meshes = 0,
    vertices = 0
  const clashes = []
  for (const [index, object] of scene.children.entries()) {
    if (object === player) break
    if (!object.isMesh || object.material.isShaderMaterial) continue
    const pos = object.geometry.attributes.position
    meshes++
    vertices += pos.count
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i)
      if (!Number.isFinite(x + y + z)) throw Error('Nonfinite scenery mesh ' + index)
      if (y < -10 || y > 16) continue
      let clash = false
      // Check the actual fast and service lanes plus both merges. Wide
      // buildings and decoration are allowed above the driver's clearance.
      if (y > 0.14 && y < 2.28 && x > 16.15 && x < 27.54 && z >= -150 && z <= 441) {
        clashes.push({ index, name: object.name || object.material.type, x, y, z, why: 'pit lane' })
        break
      }
      for (let j = -1; j <= 1 && !clash; j++) {
        const center = key(x, z) + 1000 * j
        for (let k = -1; k <= 1 && !clash; k++) {
          const stations = bins.get(center + k)
          if (!stations) continue
          for (const p of stations) {
            const h = y - p.y
            if (h < 0.135 || h > 3.85) continue
            const d2 = (x - p.x) ** 2 + (z - p.z) ** 2
            if (d2 > (p.width + 0.05) ** 2) continue
            if (Math.abs((x - p.x) * Math.sin(p.angle) - (z - p.z) * Math.cos(p.angle)) > 0.32) continue
            clashes.push({
              index,
              name: object.name || object.material.type,
              s: p.s,
              x: +x.toFixed(2),
              y: +y.toFixed(2),
              z: +z.toFixed(2),
              h: +h.toFixed(2),
              d: +Math.sqrt(d2).toFixed(2),
            })
            clash = true
            break
          }
        }
      }
      if (clash) break
    }
  }
  if (meshes < 30 || vertices < 2e5) throw Error('No circuit meshes available to inspect')
  return { meshes, vertices, clashes }
}
