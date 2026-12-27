//! expect: 5
//! expect: undefined

export {}
function focusControls(enabled: boolean) {
  if (!enabled) return null
  let active = 0
  const focus = function (time: number) {
    active = time
  }
  focus.settings = () => ({ active })
  focus.clear = () => {
    active = 0
  }
  return focus
}
class Renderer {
  focus: ReturnType<typeof focusControls> = null
  constructor(enabled: boolean) {
    this.focus = focusControls(enabled)
  }
  tick() {
    this.focus?.(5)
  }
}
interface App {
  renderer: { focus: ReturnType<typeof focusControls> }
}
async function snapshot<A extends App>(app: A) {
  const r = app.renderer
  const controls = r.focus?.settings()
  console.log(controls?.active)
}
const renderer = new Renderer(true)
renderer.tick()
snapshot({ renderer })
snapshot({ renderer: new Renderer(false) })
