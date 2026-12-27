//! expect: 7 7
//! expect: 3
export {}

class Panel {
  value = 7
  read() {
    return this.value
  }
}

function controls(state: { update: () => number; settings: () => boolean }) {
  return Object.assign(state.update, { settings: state.settings })
}

const panel = new Panel()
const handle = controls({ update: () => 3, settings: () => true })
console.log(panel.read.bind(panel)(), Panel.prototype.read.call(panel))
console.log(handle())
