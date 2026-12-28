//! expect: 0 0
//! expect: [13,323,{"x":3},2,3]
//! expect: 3 false true 4
export {}
const empty = [].slice(1, 2)
console.log(empty.length, []['slice'](0).length)
console.log(JSON.stringify(([] as any[]).concat(13, 323, { x: 3 }, [2, 3])))
const sparse: any = [, 4]
const joined = ([] as any[]).concat(sparse, 5)
console.log(joined.length, 0 in joined, 1 in joined, joined[1])
