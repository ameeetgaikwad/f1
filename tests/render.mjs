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
  await page.route('**/src/main.js*', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `
    import {makeScene} from '/src/scene.js'
    import {makeCar} from '/src/sim.js'
    import {strike} from '/src/damage.js'
    import {grid,entry} from '/src/roster.js'
    import {race} from '/src/race.js'
    import '/src/style.css'
    document.querySelector('#app').innerHTML = ''
    const canvas=document.getElementById('world')
    const scene=await makeScene(canvas)
    const state=race(grid([entry('p')],true),1)
    let now=0
    window.frame=async ({s,view,angle,driver,kind,hits,speed,steps,menu})=>{
      const car=state.cars[0]
      Object.assign(car,makeCar(0),{driver,s,d:0,v:speed,slip:0,hdg:0,steer:0,start:'away'})
      if(kind==='grid'){
        state.cars.forEach((c,i)=>Object.assign(c,makeCar(i)))
      }
      if(kind==='bend')Object.assign(car,{steer:0.075,ax:-13,ay:18,brake:0.75,brakeHeat:0.75})
      if(kind==='lock')Object.assign(car,{brake:1,ax:-20,skid:1,lockup:1})
      const cars=kind==='grid'?state.cars:[car]
      for(let i=0;i<steps;i++) {
        const dt=1/60
        if (i===1 && hits) for (const hit of hits) strike(car,...hit)
        if(kind==='drive'||kind==='lock'||kind==='bend')car.s+=car.v*dt
        scene.draw({driver,car:menu?null:car,cars,view,dt,time:now,lights:kind==='grid'?5:0,angleOffset:angle})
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
        scene.draw({driver:0,car,cars:kind==='solo'?[car]:state.cars,view:0,dt:1/60,time:i/60,lights:0})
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
    cockpit: { view: 1 },
    close: { view: 2 },
    devote: { s: 140 },
    hill: { s: 440 },
    casino: { s: 785 },
    hairpin: { s: 1223 },
    harbor: { s: 1460 },
    tunnel: { s: 1640 },
    exit: { s: 1795 },
    brake: { s: 2010 },
    tabac: { s: 2305 },
    pool: { s: 2510 },
    rascasse: { s: 2880 },
    straight: { s: 3180 },
    damage: { view: 1, hits: [[11, 1, 1]], steps: 16 },
    rearHit: { view: 2, hits: [[13, -1, -1]], steps: 13 },
    spin: { s: 2530, hits: [[21, 1, 1]], speed: 11, steps: 8 },
    flat: { s: 55, hits: [[9, -1, 0]], steps: 35 },
    lock: { s: 90, speed: 33, kind: 'lock', steps: 15 },
    drive: { s: 200, speed: 61, kind: 'drive', steps: 16 },
    bend: { s: 2025, speed: 27, kind: 'bend', steps: 12 },
  }
  for (const key of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(views)) {
    if (key === 'performance') {
      for (const kind of ['solo', 'grid'])
        console.log(kind, await page.evaluate((k) => window.benchmark(65, k), kind), 'fps')
      continue
    }
    const [s, view, driver, angle] = key.split(',').map(Number)
    const params = {
      s: 0,
      view: 0,
      driver: 0,
      angle: 0,
      kind: 'static',
      speed: 0,
      steps: 3,
      ...(views[key] || { s, view: view || 0, driver: driver || 0, angle: angle || 0, menu: s === -1 }),
    }
    const body = await page.evaluate((params) => window.frame(params), params)
    fs.writeFileSync(out + '/' + key + '.jpg', Buffer.from(body, 'base64'))
    console.log(key)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
