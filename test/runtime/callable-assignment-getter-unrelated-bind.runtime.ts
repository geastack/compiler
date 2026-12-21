//! expect: 7 7
//! expect: 3
//! expect: undefined
export {}

function create(enabled: boolean) {
  if (!enabled) return null
  const update = (time: number) => time
  const settings = () => true
  const suspend = () => false
  return { update, settings, suspend }
}

function attach(state: ReturnType<typeof create>) {
  if (!state) return null
  return Object.assign(state.update, { settings: state.settings, suspend: state.suspend })
}

class Panel {
  value = 7
  state: ReturnType<typeof create> = create(true)
  get handle() {
    return attach(this.state)
  }
  read() {
    return this.value
  }
}

const panel = new Panel()
console.log(panel.read.bind(panel)(), Panel.prototype.read.call(panel))
console.log(panel.handle?.(3))
panel.state = null
console.log(panel.handle?.(4))
