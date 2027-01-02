// Preloaded into the server. The test names a driver whose connection then
// looks full, as on a link that cannot keep up.
import { WebSocket } from 'ws'

const { get } = Object.getOwnPropertyDescriptor(WebSocket.prototype, 'bufferedAmount')
let slow
process.on('message', (name) => (slow = name))
Object.defineProperty(WebSocket.prototype, 'bufferedAmount', {
  get() {
    return slow && this.player?.name === slow ? 65536 : get.call(this)
  },
})
