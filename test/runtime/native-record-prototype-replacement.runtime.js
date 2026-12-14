// @ts-nocheck
//! expect: prototype links are live

export {}

var initial = 1,
  copy = Object.assign
function Base() {}
Base.prototype.shared = function () {
  return 7
}
function Inherit() {}
Inherit.prototype = Base.prototype
function Derived() {}

const original = (Derived.prototype = new Inherit())
copy(original, Base.prototype)
original.derived = initial
const child = new Derived()
if (!Object.hasOwn(original, 'shared') || child.shared() !== 7 || child.derived !== 1) throw new Error('prototype copy')

original.derived = 2
if (child.derived !== 2) throw new Error('live prototype')

const replacement = (Derived.prototype = new Inherit())
replacement.derived = 3
const newer = new Derived()
if (child.derived !== 2 || newer.derived !== 3) throw new Error('prototype replacement')
console.log('prototype links are live')
