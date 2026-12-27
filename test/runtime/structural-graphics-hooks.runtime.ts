interface Actual {
  width: number
  height: number
  internalWidth: number
  internalHeight: number
  aa: string
  samples: number
}

interface DisplayReport {
  width: number
  height: number
  internalWidth: number
  internalHeight: number
  aa: string
  limited: boolean
}

interface GraphicsActual extends DisplayReport {
  hudRatio: number
  samples: number
}

interface Output {
  presentation: { render(frame: Actual, ...rest: unknown[]): number }
  actual: Actual | undefined
  resize(width: number, height: number, dpr: number): Actual
}

interface RenderHost {
  graphics: Output
  render(...args: unknown[]): unknown
}

class FinalPass {
  offset = 1
  render(frame: Actual): number {
    return frame.width + frame.height + this.offset
  }
}

class GraphicsOutput<T extends Actual = Actual> {
  presentation = new FinalPass()
  frame: T | undefined
  declare actual: GraphicsActual | undefined
  resize(width: number, height: number, dpr = 1): GraphicsActual {
    return (this.actual = {
      width: width * dpr,
      height: height * dpr,
      internalWidth: width,
      internalHeight: height,
      hudRatio: dpr,
      limited: width > 2,
      aa: 'msaa',
      samples: 4
    })
  }
}

class Renderer {
  declare graphics: GraphicsOutput
  constructor() {
    this.graphics = new GraphicsOutput()
  }
  render(): number {
    return this.graphics.presentation.render(this.graphics.resize(2, 3))
  }
}

export function hook(renderer: RenderHost): void {
  const { graphics } = renderer
  const presentation = graphics.presentation
  const resize = graphics.resize.bind(graphics)
  graphics.resize = (...args) => {
    const actual = resize(...args)
    if (actual.width < 2) return actual
    const { width, height } = actual
    return (graphics.actual = { ...actual, internalWidth: width + 10, internalHeight: height, aa: 'off', samples: 0 })
  }
  const render = presentation.render
  presentation.render = (frame) => render.call(presentation, frame) * 2
}

const renderer = new Renderer()
const output = renderer.graphics
hook(renderer)
console.log(renderer.render(), new Renderer().render())
const result = output.resize(3, 5, 2)
console.log(result.width, result.internalWidth, result.aa, result.samples, result.hudRatio, result.limited, result === output.actual)
const small = output.resize(1, 1)
console.log(small.width, small.aa, small.samples, small.hudRatio, small.limited, small === output.actual)
//! expect: 12 6
//! expect: 6 16 off 0 2 true true
//! expect: 1 msaa 4 1 false true
