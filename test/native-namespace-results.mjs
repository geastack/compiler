import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve(import.meta.dirname, 'namespace-reader.ts')
const provider = resolve(import.meta.dirname, 'namespace-provider.ts')

test('A namespace call carries the same return evidence as a named import through a typeof guard', () => {
  const declarations = `
    export function flag(){const x = false as any;return x ?? 'bad'}
    export function fallback(){const x = null as any;return x ?? 'default'}
    export function count(){const x = 0 as any;return x ?? 'bad'}
  `
  const source = `
    import * as subject from './namespace-provider'
    import {flag} from './namespace-provider'
    const first = subject.flag()
    const second = subject['fallback']()
    const third = subject.count()
    const control = flag()
    const literal = subject[\`flag\`]()
    const a = typeof first === 'number' ? String(first) : JSON.stringify(first)
    const b = typeof second === 'number' ? String(second) : JSON.stringify(second)
    const c = typeof third === 'number' ? String(third) : JSON.stringify(third)
    const d = typeof control === 'number' ? String(control) : JSON.stringify(control)
    const e = typeof literal === 'number' ? String(literal) : JSON.stringify(literal)
    export const result = [a,b,c,d,e]
  `
  assert.deepEqual(executeNative(source, new Map([[provider, declarations]]), entry, '.result'), [
    'false',
    '"default"',
    '0',
    'false',
    'false'
  ])
})
