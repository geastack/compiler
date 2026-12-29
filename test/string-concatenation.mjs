import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { executableSuffix } from './executable-suffix.mjs'

const root = resolve(import.meta.dirname, '..')
const source = join(root, 'test/runtime/string-concatenation.cpp')
const include = `-I${join(root, 'src/targets/cpp/runtime')}`
const binary = join(root, `measurements/string-concatenation${executableSuffix}`)
execFileSync(process.env.CXX || 'clang++', ['-std=c++20', '-O2', '-g', '-fsanitize=address,undefined', include, source, '-o', binary], {
  stdio: 'inherit'
})
execFileSync(binary, { stdio: 'inherit' })
console.log('String concatenation: ASan/UBSan passed')
