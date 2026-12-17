// A subclass field defines its own property only when its initializer runs,
// after the base constructor returns. A base constructor that reaches the key
// before then finds the base's accessor: its getter (`10`, where the empty
// field slot read `0`) and its setter (the write reaches `backing`, and the
// field's initializer then defines the own property over it).
//! expect: 10 20
//! expect: ctor sees 10
//! expect: setter 7
//! expect: after 20 7
//! expect: wrote 5 7
//! expect: ctor sees 10
//! expect: setter 7
//! expect: setter 3
//! expect: plain 30
class Reader {
  seen: number
  constructor() {
    this.seen = this.num
  }
  get num(): number {
    return 10
  }
}
class ReadShadow extends Reader {
  // @ts-ignore -- a field may shadow an inherited accessor at run time
  num = 20
}
const read = new ReadShadow()
console.log(read.seen, read.num)

class Writer {
  backing = 1
  constructor() {
    console.log('ctor sees', this.num)
    this.num = 7
  }
  get num(): number {
    return this.backing * 10
  }
  set num(v: number) {
    console.log('setter', v)
    this.backing = v
  }
}
class WriteShadow extends Writer {
  // @ts-ignore -- a field may shadow an inherited accessor at run time
  num = 20
}
const written: Writer = new WriteShadow()
console.log('after', written.num, written.backing)
written.num = 5
console.log('wrote', written.num, written.backing)
const plain: Writer = new Writer()
plain.num = 3
console.log('plain', plain.num)
