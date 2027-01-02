const absentThenMarker = (text: string): RegExpMatchArray => text.match(/^(?:\/([^/]+)()|\/a\/([^/]+)\/([^/]+)())$/) as RegExpMatchArray

const routed = absentThenMarker('/a/1/2')
const plain: string[] = absentThenMarker('/a/1/2')
console.log(`match ${routed.indexOf('', 1)} ${routed.lastIndexOf('')} ${routed.indexOf('1')}`)
console.log(`alias ${plain.indexOf('', 1)} ${plain.lastIndexOf('')} ${plain.slice().indexOf('')}`)

const onlyAbsent = 'b'.match(/^(?:(a)|b)$/) as RegExpMatchArray
console.log(`absent ${onlyAbsent.indexOf('')} ${onlyAbsent.lastIndexOf('')} ${onlyAbsent.includes('')} ${onlyAbsent.length}`)

const empty = 'b'.match(/^()b$/) as RegExpMatchArray
console.log(`empty ${empty.indexOf('')} ${empty.lastIndexOf('')} ${empty.includes('')}`)

const pushed = absentThenMarker('/a/1/2')
pushed.push('z')
console.log(`push ${pushed.indexOf('z')} ${pushed.indexOf('')} ${pushed.lastIndexOf('')}`)

const shifted = absentThenMarker('/a/1/2')
shifted.shift()
console.log(`shift ${shifted.indexOf('2')} ${shifted.indexOf('')}`)

const reversed = absentThenMarker('/a/1/2')
reversed.reverse()
console.log(`reverse ${reversed.indexOf('/a/1/2')} ${reversed.indexOf('')} ${reversed.lastIndexOf('')}`)

const stored = absentThenMarker('/a/1/2')
stored[2] = ''
console.log(`store ${stored.indexOf('')}`)

//! expect: match 5 5 3
//! expect: alias 5 5 5
//! expect: absent -1 -1 false 2
//! expect: empty 1 1 true
//! expect: push 6 5 5
//! expect: shift 3 4
//! expect: reverse 5 0 0
//! expect: store 2
