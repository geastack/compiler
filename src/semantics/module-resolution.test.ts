import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { createModuleResolver } from './module-resolution.js'

test('ambient builtin references do not import same-named npm JavaScript', () => {
  const declaration = resolve('node_modules/@types/node/process.d.ts')
  const implementation = resolve('node_modules/punycode/index.js')
  const files = new Map([[implementation, 'module.exports = {}']])
  const resolver = createModuleResolver(
    {
      fileExists: (name) => files.has(resolve(name)),
      readFile: (name) => files.get(resolve(name))
    },
    { allowJs: true, moduleResolution: ts.ModuleResolutionKind.Bundler }
  )
  const target = (specifier: string, stated?: string) =>
    resolver.resolve(specifier, declaration, undefined, stated).implementation?.resolvedFileName
  assert.equal(target('punycode'), undefined)
  assert.equal(resolve(target('punycode/')!), implementation)
  assert.equal(target('punycode', implementation), implementation)
})
