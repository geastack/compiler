//! expect: 5
//! expect: undefined
//! expect: 5
//! expect: undefined
//! expect: 0
class Joint {
  constructor(public x: number) {}
}
type Roles = { driver?: Joint; helper?: Joint }
type Register = (j: Joint) => Promise<void>
type Handle = ((t: number) => void) & Roles & { register: Register }
type Director = { update: Handle; register: Register; roles: Handle }
function make(): Director {
  const cast: ((t: number) => void)[] = []
  const update = (t: number) => {
    for (const element of cast) element(t)
  }
  const register: Register = async (j) => {
    const driver = await Promise.resolve(j)
    switch (driver.x) {
      case 5:
        Object.assign(update, { driver })
        break
      default:
        Object.assign(update, { helper: driver })
    }
  }
  const handle: Handle = Object.assign(update, { register })
  return { update: handle, roles: handle, register }
}
function available(view: { current?: object | null; alternative?: object | null }) {
  return !!(view.current || view.alternative)
}
function check<T extends { stage: { alternative?: unknown; active(): boolean } }>(host: T) {
  const stage = host.stage
  if (stage.alternative || stage.active()) console.log('unexpected extension')
}
function checkDirect<T extends { stage: { extra?: unknown; active(): boolean } }>(host: T) {
  if (host.stage.extra || host.stage.active()) console.log('unexpected extension')
}
interface Control {
  app?: { detail: { x?: number } }
  current?: Joint
  panel?: { active(): boolean } | null
}
function panelActive(view: Control) {
  if (view.app?.detail.x !== 5) console.log('unexpected state')
  if (!view.panel) return null
  return () => (view.panel ? view.panel.active() : false)
}
class Stage {
  declare app: App<Stage>
  declare current?: Joint
  declare alternative?: Joint
  enabled = available(this)
  handle!: Handle
  ready = Promise.resolve()
  afterLoad!: () => void
  active() {
    return this.enabled
  }
  warm() {
    this.ready = this.ready.then(async () => {
      const director = make()
      this.handle = director.update
      await director.register(new Joint(5))
      this.afterLoad = () => {
        const run = () => this.handle(10)
        run()
      }
    })
  }
  show() {
    if (this.enabled) console.log('unexpected extension')
    for (const j of [this.handle.driver, this.handle.helper]) console.log(j?.x)
    this.afterLoad()
  }
}
class App<R extends { show(): void }> {
  detail = new Joint(5)
  constructor(public stage: R) {}
  frame() {
    this.stage.show()
  }
}
interface StageHost {
  enabled: boolean
  show(...args: unknown[]): unknown
}
function wrap(host: StageHost) {
  const show = host.show
  host.show = (...args) => {
    try {
      return show.call(host, ...args)
    } finally {
      console.log(args.length)
    }
  }
}
async function run() {
  const stage = new Stage()
  const app = new App(stage)
  stage.app = app
  check(app)
  stage.warm()
  await stage.ready
  if (panelActive(stage)?.()) console.log('unexpected extension')
  checkDirect({ stage })
  app.frame()
  wrap(stage)
  app.frame()
}
run()
