// `String(t)` and `console.log(t)` take an `any` argument but keep no
// reference to it, so they do not put `t` where a write through some other
// `any` reaches it: `counts[w] = 1` cannot create an own `toString` on a Tag,
// and the template and `String(t)` call Tag's `toString`.
class Tag {
  name = 't'
  toString(): string {
    return '#' + this.name
  }
}
const t = new Tag()
const counts: any = {}
for (const w of 'a b a'.split(' ')) counts[w] = 1
console.log(t.name)
console.log(`${t}`, String(t), counts.a)
//! expect: t
//! expect: #t #t 1
