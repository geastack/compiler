import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'
import { compilerRuntime } from '../../cli-runtime.js'

// test/runtime/value-current-exception.cpp exercises the owning copy with
// clang-cl. Keep its header placement true of real compiler output as well.
for (const layout of ['single', 'per-file', 'balanced'] as const) {
  test(`${layout} places the boxed throw owner outside the precompiled program header`, () => {
    const result = compile({
      rootFileNames: [resolve('test/runtime/promise-executor-throws-still-rejects.runtime.ts')],
      projectFileName: null,
      translationUnits: layout
    })
    assert.ok(result.certificate && result.units.length > 0, JSON.stringify([result.diagnostics, result.refusals]))
    const marker = '#define GEA_SPLIT_RUNTIME 1'
    const owner = '#include "gea_runtime_owner.h"'
    const owners = result.units.filter((unit) => unit.source.includes(owner))
    const declarations = result.units.filter((unit) => unit.source.includes(marker))
    if (layout === 'single') {
      assert.equal(owners.length, 0)
      assert.equal(declarations.length, 0)
      return
    }

    assert.deepEqual(
      declarations.map((unit) => unit.role),
      ['runtime-header']
    )
    const prelude = declarations[0]!.source
    assert.ok(prelude.indexOf(marker) < prelude.indexOf('#include "gea_runtime.h"'))
    assert.deepEqual(
      owners.map((unit) => unit.role),
      ['program']
    )
    const header = result.units.find((unit) => unit.role === 'header')
    assert.ok(header)
    const program = owners[0]!.source
    assert.equal(program.split('\n')[0], `#include "${header.fileName}"`)
    assert.ok(program.indexOf(owner) > program.indexOf('\n'))
    assert.ok(compilerRuntime(resolve('.')).files().includes(resolve('src/targets/cpp/runtime/gea_runtime_owner.h')))
  })
}
