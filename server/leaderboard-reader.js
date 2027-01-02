// One admin page of the leaderboard. A search reads every entry, so it stays
// off the thread that advances the race simulation.
import { parentPort, workerData } from 'node:worker_threads'
import { openStore } from './leaderboard-store.js'

const { file, ...options } = workerData
const store = openStore(file, { readOnly: true })
try {
  parentPort.postMessage(store.page(options))
} finally {
  store.close()
}
