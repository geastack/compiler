//! expect: 1 false [object Object] [object Object] ,[object Object],
class Joint {
  x = 1
}
class Drawable {
  y = 1
}
type Param = string | number | boolean | object | Joint[] | (Drawable | undefined)[]
function text(value: Param) {
  return String(value)
}
const values: (Drawable | undefined)[] = [undefined, new Drawable(), undefined]
console.log(text(1), text(false), text([new Joint()]), text({}), text(values))
