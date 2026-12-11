// ECMA-262 25.5.2.2 steps 2-3: SerializeJSONProperty asks every object it
// reaches for `toJSON`, passing the key it was read under, and serializes
// the answer without asking the answer again. A Date answers through
// `Date.prototype.toJSON`. An answer with no JSON form omits an object
// member, writes `null` as an array element, and makes the whole call
// `undefined` at the top level.
class Tagged {
  toJSON(key: string): string {
    return 'tagged[' + key + ']'
  }
}
class Vanishing {
  toJSON(): any {
    return undefined
  }
}
class AnswersWithADate {
  toJSON(): any {
    return new Date(86400000)
  }
}
interface Loose {
  tagged: any
  vanishing: any
  n: number
}

function show(label: string, value: any): void {
  console.log(label + '=' + String(JSON.stringify(value)))
}

show('date', new Date(0))
show('invalid-date', new Date(NaN))
show('nested-date', { d: new Date(0), list: [new Date(1000)] })
show('root-key', new Tagged())
show('member-key', { a: new Tagged() })
show('element-key', [new Tagged(), new Tagged()])
show('vanishing-member', { a: 1, gone: new Vanishing(), b: 2 })
show('vanishing-element', [1, new Vanishing(), 2])
show('vanishing-root', new Vanishing())
show('answer-not-asked-again', new AnswersWithADate())
show('literal-method', { toJSON: (key: string) => ({ key: key, inner: new Tagged() }) })
show('opaque', { s: new Set([1]), m: new Map([[1, 2]]), r: /re/g, e: new Error('x') })

const patched: any = new Date(0)
patched.toJSON = (key: string) => 'own[' + key + ']'
show('date-own-to-json', { d: patched })
const big: any = { toJSON: () => BigInt(1) }
try {
  show('bigint-answer', { big })
} catch (error) {
  console.log('bigint-answer threw ' + (error as Error).name)
}

const loose: Loose = { tagged: new Tagged(), vanishing: new Vanishing(), n: 1 }
console.log('record-fields=' + JSON.stringify(loose))
const tags: Tagged[] = [new Tagged(), new Tagged()]
console.log('class-array=' + JSON.stringify(tags))

//! expect: date="1970-01-01T00:00:00.000Z"
//! expect: invalid-date=null
//! expect: nested-date={"d":"1970-01-01T00:00:00.000Z","list":["1970-01-01T00:00:01.000Z"]}
//! expect: root-key="tagged[]"
//! expect: member-key={"a":"tagged[a]"}
//! expect: element-key=["tagged[0]","tagged[1]"]
//! expect: vanishing-member={"a":1,"b":2}
//! expect: vanishing-element=[1,null,2]
//! expect: vanishing-root=undefined
//! expect: answer-not-asked-again={}
//! expect: literal-method={"key":"","inner":"tagged[inner]"}
//! expect: opaque={"s":{},"m":{},"r":{},"e":{}}
//! expect: date-own-to-json={"d":"own[d]"}
//! expect: bigint-answer threw TypeError
//! expect: record-fields={"tagged":"tagged[tagged]","n":1}
//! expect: class-array=["tagged[0]","tagged[1]"]
