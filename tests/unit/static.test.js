import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { get } from 'node:http'
import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib'
import { gameCard } from '../../server/social.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const model = Buffer.from('glTF' + 'vertex '.repeat(5000))
const script = Buffer.from('export const speed = 300\n'.repeat(500))
const html = Buffer.from(`<head>${gameCard}</head><body>Redline GP</body>`)
// Report every compression the server starts.
const spy = `import zlib from 'node:zlib'
import { syncBuiltinESMExports } from 'node:module'
const real = zlib.brotliCompress
zlib.brotliCompress = (...args) => { process.send('brotli'); return real(...args) }
syncBuiltinESMExports()`

async function server(t) {
  const dir = await mkdtemp(join(tmpdir(), 'static-'))
  const dist = join(dir, 'dist')
  await mkdir(join(dist, 'assets'), { recursive: true })
  await mkdir(join(dist, 'models'))
  await writeFile(join(dist, 'index.html'), html)
  await writeFile(join(dist, 'assets/index-abcdefgh.js'), script)
  await writeFile(join(dist, 'models/bay.glb'), model)
  await writeFile(join(dist, 'sky.jpg'), 'sky')
  const child = spawn(
    process.execPath,
    ['--import', 'data:text/javascript,' + encodeURIComponent(spy), join(root, 'server.js')],
    {
      cwd: dir,
      env: { PORT: '0', NODE_ENV: 'production' },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    },
  )
  const counts = { brotli: 0 }
  child.on('message', () => counts.brotli++)
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
    await rm(dir, { recursive: true, force: true })
  })
  const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
  const port = /listening on (\d+)/.exec(line)[1]
  // Raw requests, so no client decodes or revalidates on the test's behalf.
  async function ask(path, headers = {}, method = 'GET') {
    const response = await new Promise((resolve, reject) =>
      get({ port, path, method, headers, agent: false }, resolve).on('error', reject),
    )
    const chunks = []
    for await (const chunk of response) chunks.push(chunk)
    return { status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }
  }
  return { dist, ask, counts }
}
const br = { 'Accept-Encoding': 'gzip, br' }

test('models and bundles use the built Brotli copy and decode to the original', async (t) => {
  const { dist, ask, counts } = await server(t)
  for (const [path, original] of [
    ['/models/bay.glb', model],
    ['/assets/index-abcdefgh.js', script],
  ]) {
    const built = brotliCompressSync(original)
    await writeFile(join(dist, path + '.br'), built)
    const small = await ask(path, br)
    assert.equal(small.headers['content-encoding'], 'br')
    assert.ok(small.body.equals(built))
    assert.ok(brotliDecompressSync(small.body).equals(original))
    for (const headers of [{}, { 'Accept-Encoding': 'gzip, deflate' }, { 'Accept-Encoding': 'br;q=0' }]) {
      const plain = await ask(path, headers)
      assert.equal(plain.headers['content-encoding'], undefined)
      assert.ok(plain.body.equals(original))
      assert.notEqual(plain.headers.etag, small.headers.etag)
      assert.equal(plain.headers.vary, 'Accept-Encoding')
    }
    const head = await ask(path, br, 'HEAD')
    assert.equal(head.status, 200)
    assert.equal(head.body.length, 0)
    for (const name of ['content-length', 'content-encoding', 'content-type', 'etag', 'vary'])
      assert.equal(head.headers[name], small.headers[name], name)
    assert.equal((await ask(path + '.br', br)).status, 404)
  }
  assert.equal(counts.brotli, 0)
})

test('simultaneous requests share one compression when the built copy is missing', async (t) => {
  const { ask, counts } = await server(t)
  for (const path of ['/models/bay.glb', '/assets/index-abcdefgh.js', '/', '/?room=ABCDE']) {
    counts.brotli = 0
    const replies = await Promise.all(Array.from({ length: 20 }, () => ask(path, br)))
    for (const reply of replies) {
      assert.equal(reply.status, 200)
      assert.ok(reply.body.equals(replies[0].body))
    }
    assert.equal(counts.brotli, 1, path)
  }
  const bay = await ask('/models/bay.glb', br)
  assert.ok(brotliDecompressSync(bay.body).equals(model))
})

test('a matching ETag answers 304 and keeps the caching headers', async (t) => {
  const { ask } = await server(t)
  for (const [path, encoding] of [
    ['/models/bay.glb', br],
    ['/models/bay.glb', {}],
    ['/assets/index-abcdefgh.js', br],
    ['/', br],
    ['/sky.jpg', br],
  ]) {
    const full = await ask(path, encoding)
    const { etag } = full.headers
    assert.match(etag, /^"[\w-]+"$/)
    for (const match of [etag, 'W/' + etag, `"old", W/"older" , ${etag}`, `"old",W/${etag}`, '*', ' * '])
      for (const method of ['GET', 'HEAD']) {
        const { status, headers, body } = await ask(path, { ...encoding, 'If-None-Match': match }, method)
        assert.equal(status, 304, path + ' ' + match)
        assert.equal(body.length, 0)
        for (const name of ['etag', 'vary', 'cache-control'])
          assert.equal(headers[name], full.headers[name], name)
        assert.equal(headers['content-length'], undefined)
        assert.equal(headers['content-encoding'], undefined)
      }
    for (const other of ['"old"', etag.slice(1, -1), etag.slice(0, -2) + '"', '"*"', '']) {
      const { status, body } = await ask(path, { ...encoding, 'If-None-Match': other })
      assert.equal(status, 200, path + ' ' + other)
      assert.ok(body.equals(full.body))
    }
  }
  const plain = await ask('/models/bay.glb')
  const other = await ask('/models/bay.glb', { ...br, 'If-None-Match': plain.headers.etag })
  assert.equal(other.status, 200, 'the plain copy cannot validate the Brotli one')
})

test('invitations stay private, without an ETag or 304', async (t) => {
  const { ask } = await server(t)
  const home = await ask('/')
  for (const match of ['*', home.headers.etag]) {
    const invite = await ask('/?room=ABCDE', { 'If-None-Match': match })
    assert.equal(invite.status, 200)
    assert.equal(invite.headers.etag, undefined)
    assert.equal(invite.headers['cache-control'], 'private,no-store')
    assert.match(invite.body.toString(), /Race me at Sepang/)
  }
  assert.ok((await ask('/')).body.equals(html))
})

test('a missing file is looked up again and a rebuilt one replaces the old copy', async (t) => {
  const { dist, ask } = await server(t)
  for (const path of ['/models/new.glb', '/assets/new-abcdefgh.js']) {
    assert.equal((await ask(path, br)).status, 404)
    await writeFile(join(dist, path), model)
    assert.ok(brotliDecompressSync((await ask(path, br)).body).equals(model))
  }
  const before = await ask('/models/bay.glb')
  await writeFile(join(dist, 'models/bay.glb'), script)
  await utimes(join(dist, 'models/bay.glb'), 1, 1)
  const after = await ask('/models/bay.glb', { 'If-None-Match': before.headers.etag })
  assert.equal(after.status, 200)
  assert.ok(after.body.equals(script))
})
