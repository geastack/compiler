//! expect: 4 9
export {}
interface UserData {
  trace?: boolean
  print?: unknown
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
Object.assign(model.userData, JSON.parse('{"print":{"left":{"sole":[4],"heel":[8]}}}'))
const print = marksOf(model).print
const item = print.left!
item.heel[0] = 9
console.log(item.sole[0], marksOf(model).print.left!.heel[0])
