//! expect: visited a1,c30,b20,d4
//! expect: receiver 54
function makeChildren(): Map<string, number> {
  const children = new Map<string, number>()
  children.set('a', 1)
  children.set('b', 2)
  children.set('c', 3)
  return children
}

const children = makeChildren()
const visited: string[] = []
children.forEach((value, key, owner) => {
  if (owner !== children) throw new Error('incorrect callback receiver')
  visited.push(key + String(value))
  if (key === 'a') {
    owner.delete('a')
    owner.delete('b')
    owner.set('c', 30)
    owner.set('b', 20)
    owner.set('d', 4)
  }
  return value
})
console.log('visited', visited.join(','))

const state = { total: 0 }
children.forEach(function (this: { total: number }, value: number) {
  this.total += value
}, state)
console.log('receiver', state.total)
