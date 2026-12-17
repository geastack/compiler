// A method read as a value selects the prototype implementation by the
// object's class, and an instance whose own field shadows the method answers
// with whatever that field holds, which no prototype selection can name. The
// read used to select the base's method for the subclass's instance (`result
// 7` where JavaScript prints `result 14`); it is refused by name instead.
//! expect-refusal: own field shadows it with a value no prototype selection holds
class Scale {
  times(a: number): number {
    return a
  }
}
class Double extends Scale {
  times = (a: number): number => a * 2
}
const scales: Scale[] = [new Double(), new Scale()]
const first = scales[0]!
const times = first.times
console.log('result', times.call(first, 7))
