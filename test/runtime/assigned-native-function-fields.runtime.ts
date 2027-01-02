//! expect: 6 11
//! expect: 12 16
//! expect: 21
//! expect: 16
class Joint {
  constructor(public x: number) {}
}
function make(grip: number) {
  const knees = [new Joint(grip), new Joint(grip + 2)]
  const walls = () => grip + 7
  const settle = () => {
    knees[0]!.x++
  }
  return Object.assign(settle, { knees, walls })
}
function makePose(n: number) {
  return Object.assign((x: number) => n + x, {
    regrip() {
      n++
    }
  })
}
function makeHand(n: number) {
  const lids = (a: number, b: number) => n + a + b
  const pose = () => {
    n++
  }
  return Object.assign(pose, { lids })
}
const left = make(5),
  right = make(9)
left()
console.log(left.knees[0]!.x, right.knees[1]!.x)
console.log(left.walls(), right.walls())
const carry = makePose(12)
carry.regrip()
console.log(carry(8))
const head = makeHand(4)
head()
console.log(head.lids(3, 8))
