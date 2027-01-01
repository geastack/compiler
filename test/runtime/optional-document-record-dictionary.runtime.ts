//! expect: 4 8
export {}
interface UserData {
  trace?: boolean
}
class Model {
  userData: UserData = {}
}
interface Marks {
  print: Record<string, { sole: number[]; heel: number[] }>
}
function marksOf(model: Model): Marks {
  const marks = model.userData as Partial<Marks>
  if (!marks.print) throw Error('missing print')
  return marks as Marks
}
const model = new Model()
model.userData = JSON.parse('{"print":{"left":{"sole":[4],"heel":[8]}}}')
const item = marksOf(model).print.left!
console.log(item.sole[0], item.heel[0])
