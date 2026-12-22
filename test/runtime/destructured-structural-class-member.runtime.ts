class Graphics {
  resize(width: number, dpr = 1): number {
    return width * dpr
  }
}

class Host {
  graphics = new Graphics()
}

function install(host: { graphics: { resize(width: number, dpr: number): number } }): void {
  const { graphics } = host
  const resize = graphics.resize.bind(graphics)
  graphics.resize = (...args) => resize(...args) + 1
}

const host = new Host()
install(host)
console.log(host.graphics.resize(2, 3))
console.log(host.graphics.resize(2))

//! expect: 7
//! expect: 3
