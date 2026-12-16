import { cars } from './roster.js'

const garage = document.createElement('ul')
for (const car of cars) {
  const item = document.createElement('li')
  item.textContent = `${car.name} · ${car.paint}`
  garage.append(item)
}
document.querySelector('#app').append(garage)
