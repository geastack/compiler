// A class reference represents null and undefined as native sentinels.
// The projected structural union has separate arms for those same values.
class Eye {
  x = 2
  y = 3
  z = 4
}
type Attention = { x: number; y: number; z: number; weight?: number }

function cue(seated: boolean, attention?: Attention | null, guest?: number): void {
  const look = seated && attention && guest !== undefined ? guest : (attention?.weight ?? 0)
  const directed = attention && guest !== undefined
  console.log(attention === null, attention === undefined, look, attention?.x, directed)
}

type Cue = (seated: boolean, attention?: Attention | null, guest?: number) => void

class Renderer {
  send: Cue = cue
  eye = new Eye()
  reads = 0

  pick(inside: boolean): Eye | null {
    this.reads++
    return inside ? this.eye : null
  }

  draw(inside: boolean): void {
    const eye = this.eye
    this.send(true, inside ? eye : null, 2)
    this.send(true, inside ? eye : undefined, 3)
    this.send(true, this.pick(inside), 4)
  }
}

const renderer = new Renderer()
renderer.draw(true)
renderer.draw(false)
console.log(renderer.reads)

//! expect: false false 2 2 true
//! expect: false false 3 2 true
//! expect: false false 4 2 true
//! expect: true false 0 undefined null
//! expect: false true 0 undefined undefined
//! expect: true false 0 undefined null
//! expect: 2
