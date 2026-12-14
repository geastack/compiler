import assert from 'node:assert/strict'
import test from 'node:test'
import { reusedSwitchCallbackSourceTransform } from './reused-switch-callback-source-transform.js'

const source = `
"use strict";
function run(mode, input, deliver) {
  const before = input;
  let pending = true;
  outer: do
    try {
      if (pending) {
        input = before;
        switch (mode) {
          case 1:
            input = function () { return before };
            deliver(input, input);
            break outer;
          default:
            return input;
        }
      }
      break outer;
    } catch {
      pending = false;
    }
  while (1);
  return before;
}
return run;
`

const transform = (text: string) => reusedSwitchCallbackSourceTransform({ fileName: 'case.js', text })

test('a callback in an exiting switch arm gets its own binding without changing observable behavior', () => {
  const rewritten = transform(source)
  assert.ok(rewritten)
  assert.match(rewritten, /\{ let input; input = function/)
  const execute = (text: string) => {
    const run = new Function(text)()
    const received: unknown[] = []
    const output = run(1, 42, (first: Function, second: Function) => {
      received.push(first.name, first === second, first.toString(), first())
      throw new Error('retry')
    })
    return { output, received }
  }
  assert.deepEqual(execute(rewritten), execute(source))
})

test('an observable parameter store is kept', () => {
  assert.equal(transform(source.replace('pending = false;', 'pending = false; deliver(input);')), null)
  assert.equal(transform(source.replace('return before;\n}', 'return input;\n}')), null)
  assert.equal(transform(source.replace('input = function () { return before }', 'input = function () { return input }')), null)
  assert.equal(transform(source.replace('"use strict";', '0; "use strict";')), null)
})
