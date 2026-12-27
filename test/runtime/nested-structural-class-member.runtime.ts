class Graphics {
  presentation = new Presentation()

  resize(width: number, dpr = 1): number {
    return width * dpr
  }
}

class Presentation {
  base = 5

  render(width: number): number {
    return this.base + width
  }
}

class Host {
  graphics = new Graphics()

  render(): number {
    return this.graphics.presentation.render(2)
  }
}

interface StructuralHost {
  graphics: {
    presentation: { render(width: number): number }
    resize(width: number, dpr: number): number
  }
  render(): number
}

export function present(renderer: StructuralHost): void {
  const { graphics: display } = renderer
  const presentation = display.presentation
  const original = presentation.render
  presentation.render = (width) => original.call(presentation, width) * 2
}

const host = new Host()
present(host)
console.log(host.render())
console.log(new Host().render())

//! expect: 14
//! expect: 7
