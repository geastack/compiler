import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

test('a conditional local retains a concrete class supplied through a structural parameter', () => {
  const entry = resolve('test/runtime/object-assign-literal-target-merges-optional-options.runtime.ts')
  const source = `
    interface Body { x: number; z: number; hp: number }
    interface Street { x: number; z: number; foes: readonly Body[] }
    class Actor { x = 1; z = 2; hp = 5 }
    class Town { x = 7; z = 9; foes = [new Actor()] }
    class View {
      update(town: Street, j: number) {
        const o = j === 4 ? town : town.foes[j]!
        if (j !== 4 && (o as Body).hp === 0) return 0
        return o.x + o.z
      }
    }
    const view = new View()
    const town = new Town()
    console.log(view.update(town, 4), view.update(town, 0))
    export {}
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    sourceOverlay: new Map([[entry, source]]),
    closedScriptScope: true,
    statedModuleSet: true
  })
  assert.ok(result.certificate)
  assert.ok(result.source)
  assert.ok(!result.source.includes('native sum selection has no matching alternative'))
})
