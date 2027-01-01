//! expect: undefined
//! expect: 5
class Joint {
  constructor(public x: number) {}
}
type Handle = (() => void) & { driver?: Joint; register: (j: Joint) => void }
function make() {
  const update = () => {}
  const register = (j: Joint) => {
    Object.assign(update, { driver: j })
  }
  const handle: Handle = Object.assign(update, { register })
  return { update: handle, register }
}
class Stage {
  readonly handle: Handle
  constructor(readonly factory = make()) {
    this.handle = factory.update
  }
  show() {
    console.log(this.handle.driver?.x)
  }
}
const stage = new Stage()
stage.show()
stage.factory.register(new Joint(5))
stage.show()
