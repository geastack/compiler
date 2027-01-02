//! expect: 2
class Scene {
  id = 1
}
export class App {
  declare paint: (v: Scene) => void
  setup() {
    this.paint = (v) => {
      v.id = 2
    }
    this.paint(new Scene())
  }
  tick(obj: Scene) {
    this.paint?.(obj)
  }
}
const app = new App()
app.setup()
const scene = new Scene()
app.tick(scene)
const dst = { id: 0 }
Object.assign(dst, scene)
console.log(dst.id)
