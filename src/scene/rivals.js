// One car for each rival, kept between races. A new field repaints the cars it
// doesn't need before it builds any more.
export function rivalCars(build, repaint) {
  const cars = new Map()
  function get(driver, field) {
    let car = cars.get(driver)
    if (car) return car
    const spare = [...cars.keys()].find((other) => !field.includes(other))
    if (spare === undefined) car = build(driver)
    else {
      car = cars.get(spare)
      cars.delete(spare)
      repaint(car, driver)
    }
    cars.set(driver, car)
    return car
  }
  return {
    get,
    all: () => cars.values(),
    // Build or repaint one missing car at a time, so the menu keeps moving.
    prepare(field) {
      const next = field.find((driver) => !cars.has(driver))
      return next === undefined ? null : get(next, field)
    },
  }
}
