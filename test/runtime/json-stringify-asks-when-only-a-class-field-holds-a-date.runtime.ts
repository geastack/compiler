// A class field typed Date can answer toJSON even where no operation stores a
// Date into it, so this program asks. The pass that keeps field initializers
// and the writer it emits must agree on that: a class reached only through
// `any` keeps its initializer, and the asking writer prints it. Expected
// lines are node's output.
class Holder {
  d!: Date
  tag = 'h'
}
class Point {
  n = 7
}
const keep = new Holder()
console.log('tag', keep.tag)
const loose: any = new Point()
console.log('root', JSON.stringify(loose))
console.log('member', JSON.stringify({ loose }))
//! expect: tag h
//! expect: root {"n":7}
//! expect: member {"loose":{"n":7}}
