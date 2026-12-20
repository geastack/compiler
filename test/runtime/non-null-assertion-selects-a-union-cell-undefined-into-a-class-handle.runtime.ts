// `x!` is erased at run time (it is a TypeScript type assertion), so a
// `Box | null | undefined` cell that holds `undefined` hands the `Box` formal
// `undefined` (ECMA-262 6.1.1). The cell gets it from a no-argument
// resumption (ECMA-262 27.5.3.3), at module level and in a generator local,
// or from a plain write; a `null` write still reads as `null`.
//! expect: resumed u
//! expect: local u
//! expect: written u
//! expect: nulled null
//! expect: kept box

class Box {
  n = 1
}
function bare(v: Box): string {
  return v === undefined ? 'u' : v === null ? 'null' : 'box'
}

let resumed: Box | null | undefined = new Box()
function* resumes(): Generator<string, void, Box> {
  resumed = yield 'start'
  yield 'x'
}
const resuming = resumes()
resuming.next()
resuming.next()
console.log('resumed', bare(resumed!))

function* locals(): Generator<string, void, Box> {
  let local: Box | null | undefined = new Box()
  local = yield 'start'
  yield bare(local!)
}
const local = locals()
local.next()
console.log('local', local.next().value)

let written: Box | null | undefined = new Box()
function clear(): void {
  written = undefined
}
clear()
console.log('written', bare(written!))

let nulled: Box | null | undefined = new Box()
function blank(): void {
  nulled = null
}
blank()
console.log('nulled', bare(nulled!))

let kept: Box | null | undefined
function fill(): void {
  kept = new Box()
}
fill()
console.log('kept', bare(kept!))
