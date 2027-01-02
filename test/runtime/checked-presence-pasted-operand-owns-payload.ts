// A guarded replacement of render pastes the target into multiple call arms.
// The checked field read can yield a temporary Optional. Its payload must
// outlive the call even when the owner is a separate statement.
//! expect: 7 7

class Target {
  value = 7
  get texture() {
    return this.value
  }
}

class Pass {
  result = 0
  render(target: Target): void {
    this.result = target.texture
  }
}

class Pipeline {
  target?: Target
  normal = new Pass()
  constructor() {
    this.target = new Target()
  }
  run(): number {
    if (this.target) {
      try {
        this.normal.render(this.target)
        return this.normal.result
      } finally {
        this.normal = new Pass()
      }
    }
    return -1
  }
}

const pipeline = new Pipeline()
const other = new Pass()
other.render = pipeline.normal.render
other.render(new Target())
console.log(pipeline.run(), other.result)
