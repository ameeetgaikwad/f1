import { readFileSync } from 'node:fs'
import { snapshotReader } from '../../src/net/snapshot-delta.js'

// What the page sees on a race socket. Attach this before the race starts,
// because each list of changes builds on the snapshot before it.
export function onPacket(socket, receive) {
  const read = snapshotReader()
  socket.on('framereceived', ({ payload }) => receive(read(payload)))
}

// For addInitScript: snapshotReader() for hooks that run inside the page.
const codec = readFileSync(new URL('../../src/net/snapshot-delta.js', import.meta.url), 'utf8')
export const pageReader = `window.snapshotReader = (() => { ${codec.replaceAll('export ', '')}
return snapshotReader })()`
