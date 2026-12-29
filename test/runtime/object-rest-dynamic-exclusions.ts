//! expect: x {"y":"y","z":"z"}
//! expect: true x {"y":"y","z":"z"}
//! expect: {"x":"x","rest":{"y":"y","z":"z"}}

const source: any = JSON.parse('{"x":"x","y":"y","z":"z"}')
const { x: renamed, ...remaining } = source
console.log(renamed, JSON.stringify(remaining))

let x, rest
const original = ({ x, ...rest } = source)
console.log(original === source, x, JSON.stringify(rest))

function collect() {
  let x, y, z, rest
  {
    const v: any = { x: 'x', y: 'y', z: 'z' }
    const { x, ...rest } = v
    return { x, y, z, rest }
  }
}
console.log(JSON.stringify(collect()))
