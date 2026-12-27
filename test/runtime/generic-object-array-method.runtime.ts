//! expect: 3 2
//! expect: 6 3
//! expect: 9 4
export {}

interface Sample {
  x: number
  z: number
  active?: boolean
}

class Contact {
  x = 1
  z = 2
}

class Sum {
  value = 0
  add<S extends Sample>(samples: S[]): void {
    for (const sample of samples) {
      this.value += sample.x + sample.z
      sample.x++
    }
  }
}

function controller() {
  const sum = new Sum()
  function update<S extends Sample>(samples: S[]): void {
    sum.add(samples)
  }
  return { sum, update }
}

class Renderer {
  readonly state: ReturnType<typeof controller> = controller()
  readonly contacts = [new Contact()]
  run(): void {
    this.state.update(this.contacts)
    console.log(this.state.sum.value, this.contacts[0]!.x)
  }
}

function inline() {
  const count = { value: 0 }
  return {
    count,
    add<T extends Sample>(items: T[]): void {
      for (const item of items) {
        count.value += item.x + item.z
        item.x++
      }
    }
  }
}

new Renderer().run()
const first = inline()
const second = inline()
const inputs = [{ x: 2, z: 4, active: true }]
first.add(inputs)
console.log(first.count.value, inputs[0]!.x)
inputs[0]!.z = 6
second.add(inputs)
console.log(second.count.value, inputs[0]!.x)
