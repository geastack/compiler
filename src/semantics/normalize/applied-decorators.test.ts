import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { censusReachability } from './reachability.js'

const entry = resolve('test/fixtures/applied-decorators.ts')

const programOf = (sources: ReadonlyMap<string, string>) => {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, experimentalDecorators: true }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile
  host.getSourceFile = (fileName, language, ...rest) => {
    const text = sources.get(fileName)
    return text === undefined ? read(fileName, language, ...rest) : ts.createSourceFile(fileName, text, language)
  }
  host.fileExists = (
    (exists) => (fileName: string) =>
      sources.has(fileName) || exists(fileName)
  )(host.fileExists)
  return ts.createProgram([...sources.keys()], options, host)
}

const reachabilityOf = (source: string) => {
  const program = programOf(new Map([[entry, source]]))
  const file = program.getSourceFile(entry)!
  return { file, reachable: censusReachability({ checker: program.getTypeChecker(), files: [file], entries: [file] }) }
}

const classNamed = (file: ts.SourceFile, name: string): ts.ClassDeclaration =>
  file.statements.find((statement): statement is ts.ClassDeclaration => ts.isClassDeclaration(statement) && statement.name?.text === name)!

const mark = `function mark(_target: object, _key: string | symbol | undefined, _index: number): void {}`

test('a static method whose only decorator is on a parameter is not pruned', () => {
  const { file, reachable } = reachabilityOf(`${mark}
    class Point { x = 1; static scaled(@mark factor: number): number { return factor } static plain(factor: number): number { return factor } }
    console.log(new Point().x)`)
  const [, scaled, plain] = classNamed(file, 'Point').members
  assert.equal(reachable.memberIsPruned(scaled!), false)
  // The control: the same method without the decorator is pruned.
  assert.equal(reachable.memberIsPruned(plain!), true)
})

test('a class nothing references is kept when a member parameter is decorated', () => {
  const { file, reachable } = reachabilityOf(`${mark}
    class Used { m(@mark value: number): number { return value } }
    class Unused { m(value: number): number { return value } }
    console.log('end')`)
  const live = reachable.statementsOf(file)
  assert.ok(live.includes(classNamed(file, 'Used')))
  assert.ok(!live.includes(classNamed(file, 'Unused')))
})

test('reading a class with typeof keeps it defined without constructing it', () => {
  const { file, reachable } = reachabilityOf(`class Un { k = 1 }
    console.log(typeof Un)`)
  const un = classNamed(file, 'Un')
  assert.ok(reachable.statementsOf(file).includes(un))
  assert.equal(reachable.classConstructionIsReachable?.(un), false)
  assert.equal(reachable.memberIsPruned((un.members[0] as ts.PropertyDeclaration).initializer!), true)
})

test('a parenthesized typeof constructs nothing, an alias may', () => {
  const inspected = reachabilityOf(`class Un { k = 1 }
    console.log(typeof (Un))`)
  assert.equal(inspected.reachable.classConstructionIsReachable?.(classNamed(inspected.file, 'Un')), false)
  const aliased = reachabilityOf(`class Un { k = 1 }
    const K = Un
    console.log(typeof K)`)
  assert.equal(aliased.reachable.classConstructionIsReachable?.(classNamed(aliased.file, 'Un')), true)
})

test('a static block or static initializer can construct its class through this, so typeof or instanceof constructs it', () => {
  for (const member of ['static { Reflect.construct(this, []) }', 'static made: object = Reflect.construct(this, [])']) {
    const { file, reachable } = reachabilityOf(`class Un { k = 1; ${member} }
      const value: object = {}
      console.log(typeof Un, value instanceof Un)`)
    assert.equal(reachable.classConstructionIsReachable?.(classNamed(file, 'Un')), true, member)
  }
})

test('a base class whose static code can construct it is constructed when only its subclass is read', () => {
  const { file, reachable } = reachabilityOf(`class Base { k = 1; static { Reflect.construct(this, []) } }
    class Un extends Base {}
    console.log(typeof Un)`)
  assert.equal(reachable.classConstructionIsReachable?.(classNamed(file, 'Base')), true)
})

test('static code that reads neither this nor super leaves its class unconstructed', () => {
  const { file, reachable } = reachabilityOf(`class Un { k = 1; static made = 1; static { console.log('defined') } }
    console.log(typeof Un)`)
  assert.equal(reachable.classConstructionIsReachable?.(classNamed(file, 'Un')), false)
})

test('static code constructs its class only where this or super can reach construction', () => {
  const constructs = (members: string, extra = '') => {
    const { file, reachable } = reachabilityOf(`${extra} class Un ${extra ? 'extends Base ' : ''}{ k = 1; ${members} }
      console.log(typeof Un)`)
    return reachable.classConstructionIsReachable?.(classNamed(file, 'Un'))
  }
  const registry = `const names: string[] = []`
  for (const inert of [
    `static { ${registry}; names.push(this.name, this['name']) }`,
    'static Inner = class { v = 1 }',
    'static Inner = class { static self = this; m() { return this } }',
    'static count = 0; static { this.count = 1; console.log(typeof this) }',
    'static { const f = function (this: unknown) { return this }; console.log(f, { m() { return this } }) }'
  ])
    assert.equal(constructs(inert), false, inert)
  for (const escaping of [
    'static { console.log(this) }',
    'static { this.make() } static make(): void {}',
    'static { const f = () => this; f() }',
    'static self = this',
    'static Sub = class extends this {}',
    'static { console.log(this.prototype) }',
    "static { const key: keyof typeof Un = 'made'; console.log(this[key]) } static get made(): object { return {} }",
    'static get made(): object { return Reflect.construct(this, []) } static { console.log(this.made) }',
    // A cast hides the getter behind a property the checker synthesises.
    ...['typeof Un | { made: number }', 'typeof Un & { extra?: 1 }', "Pick<typeof Un, 'made'>", "Readonly<Pick<typeof Un, 'made'>>"].map(
      (cast) => `static get made(): object { return Reflect.construct(this, []) } static { console.log((this as ${cast}).made) }`
    ),
    "static get made(): object { return Reflect.construct(this, []) } static { console.log((this as unknown as { made: 1 })['made']) }"
  ])
    assert.equal(constructs(escaping), true, escaping)
  // A getter its base declares runs with the subclass as its receiver.
  const base = `class Base { static get made(): object { return Reflect.construct(this, []) } }`
  assert.equal(constructs('static { console.log(super.made) }', base), true)
  assert.equal(constructs('static { console.log(this.made) }', base), true)
  // A field declared over the base getter adds no property, so the getter still runs.
  assert.equal(constructs('declare static made: object; static { console.log(this.made) }', base), true)
  // A base written as a cast, or held in a variable typed by one, hides the getter.
  const cast = `${base} type Made = { made: object; new (): object } class Plain { static made: object = {} }`
  for (const heritage of ['(Base as Made)', '(<Made>Base)', 'Hidden', '(Base as unknown as typeof Plain)'])
    for (const read of ['this.made', 'super.made']) {
      const { file, reachable } = reachabilityOf(`${cast} const Hidden = Base as Made
        class Un extends ${heritage} { k = 1; static { console.log(${read}) } }
        console.log(typeof Un)`)
      assert.equal(reachable.classConstructionIsReachable?.(classNamed(file, 'Un')), true, `${heritage} ${read}`)
    }
})

test('a class whose static code can construct it is constructed even when nothing reads it', () => {
  const { file, reachable } = reachabilityOf(`class Un { k = 1; static { Reflect.construct(this, []) } }
    console.log('end')`)
  assert.equal(reachable.classConstructionIsReachable?.(classNamed(file, 'Un')), true)
})

// A type-only import is erased, so the class is never defined and its
// decorators never apply.
test('a decorated method of a class imported only as a type opens nothing', () => {
  const lib = resolve('test/fixtures/applied-decorators-lib.ts')
  const program = programOf(
    new Map([
      [entry, `import type { Scaled } from './applied-decorators-lib'\nconst p: Pick<Scaled, 'x'> = { x: 1 }\nconsole.log(p.x)`],
      [lib, `${mark}\nexport class Scaled { x = 1; scaled(@mark factor: number): number { return factor } }`]
    ])
  )
  const files = [program.getSourceFile(entry)!, program.getSourceFile(lib)!]
  const reachable = censusReachability({ checker: program.getTypeChecker(), files, entries: [files[0]!] })
  assert.equal(reachable.classIsLayoutOnly(classNamed(files[1]!, 'Scaled')), true)
  assert.deepEqual(
    reachable.statementsOf(files[1]!).filter((statement) => !ts.isClassDeclaration(statement)),
    []
  )
})

// The annotation opens the global class layout-only, holding its methods
// back, before the call reaches the body that defines it.
test('a decorated method held back while its class was layout-only is kept once the class is defined', () => {
  const lib = resolve('test/fixtures/applied-decorators-lib.ts')
  const program = programOf(
    new Map([
      [
        entry,
        `function make(): number { return new Scaled().x }
        console.log(make())
        const p: Pick<Scaled, 'x'> = { x: 1 }
        console.log(p.x)`
      ],
      [
        lib,
        `${mark}\nclass Scaled { x = 1; scaled(@mark factor: number): number { return factor } @named other(): void {} }\nfunction named(_target: object, _key: string): void {}`
      ]
    ])
  )
  const files = [program.getSourceFile(entry)!, program.getSourceFile(lib)!]
  const reachable = censusReachability({ checker: program.getTypeChecker(), files, entries: [files[0]!] })
  const [, scaled, other] = classNamed(files[1]!, 'Scaled').members
  assert.equal(reachable.memberIsPruned(scaled!), false)
  assert.equal(reachable.memberIsPruned(other!), false)
})

const compiled = (source: string) => compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })

const refusedAsDecorator = (source: string) => {
  const result = compiled(source)
  assert.equal(result.certificate, null)
  assert.match(JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }), /a decorator is not lowered/)
}

const tag = `function tag<C>(value: C, _context: ClassDecoratorContext): C { console.log('tagged'); return value }`

test('a decorated class expression is refused', () => {
  refusedAsDecorator(`${tag}
    const Point = @tag class { x = 1 }
    console.log(new Point().x)`)
})

test('a decorated generic class nothing instantiates is refused', () => {
  refusedAsDecorator(`${tag}
    @tag class Box<T> { constructor(readonly value: T) {} }
    console.log('end')`)
})

test('a decorated field of a class nothing constructs is refused', () => {
  refusedAsDecorator(`function doubled(_value: undefined, _context: ClassFieldDecoratorContext): (initial: number) => number {
      return (initial) => initial * 2
    }
    class Unused { @doubled size = 4 }
    console.log('end')`)
})

// Only the computed key makes `Derived` live, so `Unused` is live through
// its heritage alone and its instance field initializer is pruned.
test('a decorator inside the pruned field initializer of a class nothing constructs is not refused', () => {
  const result = compiled(`${tag}
    class Unused { inner = @tag class {} }
    function key(): string { return 'k' }
    class Derived extends Unused { [key()](): number { return 1 } }
    console.log('end')`)
  assert.ok(result.certificate, JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }))
})

// A static block runs at definition, but a function it declares runs only
// when called, and it can be called only through the binding it declares.
test('a function its block never names applies no decorator, one it calls or invokes at once does', () => {
  const { file, reachable } = reachabilityOf(`${tag}
    class Box<T> {
      static {
        function never(): void { @tag class A {} }
        const later = (): void => { @tag class B {} }
        function called(): void { @tag class C {} }
        const listed = (): void => { @tag class D {} }
        called()
        console.log({ listed })
        ;(function (): void { @tag class E {} })()
      }
    }
    console.log(typeof Box)`)
  const functions: ts.SignatureDeclaration[] = []
  const collect = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node)) functions.push(node)
    ts.forEachChild(node, collect)
  }
  collect(classNamed(file, 'Box'))
  assert.deepEqual(
    functions.map((node) => reachable.functionIsUncalled?.(node)),
    [true, true, false, false, false]
  )
})

test('a decorator in a function a static block never calls is not refused', () => {
  for (const generic of ['<T>', '']) {
    const result = compiled(`${tag}
      class Box${generic} {
        static {
          function never(): void { @tag class Local {} }
          const later = (): void => { @tag class Other {} }
        }
      }
      console.log(typeof Box)`)
    assert.ok(result.certificate, JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }))
  }
})

test('a decorator in a function a static block calls or invokes at once is refused', () => {
  for (const body of [
    'function local(): void { @tag class Local {} } local()',
    ';(function (): void { @tag class Local {} })()',
    ';((): void => { @tag class Local {} })()'
  ])
    refusedAsDecorator(`${tag}
      class Box<T> { static { ${body} } }
      console.log('end')`)
})

// A layout-only class is never defined, so its decorators name nothing.
test('a decorator on a computed-key method of a class imported only as a type opens nothing', () => {
  const lib = resolve('test/fixtures/applied-decorators-lib.ts')
  const program = programOf(
    new Map([
      [entry, `import type { Scaled } from './applied-decorators-lib'\nconst p: Pick<Scaled, 'x'> = { x: 1 }\nconsole.log(p.x)`],
      [
        lib,
        `export function deco(_t: object, _k: string | symbol, _d: PropertyDescriptor): void {}\nexport class Scaled { x = 1; @deco ['scaled'](factor: number): number { return factor } }`
      ]
    ])
  )
  const files = [program.getSourceFile(entry)!, program.getSourceFile(lib)!]
  const reachable = censusReachability({ checker: program.getTypeChecker(), files, entries: [files[0]!] })
  assert.equal(reachable.classIsLayoutOnly(classNamed(files[1]!, 'Scaled')), true)
  assert.deepEqual(
    reachable.statementsOf(files[1]!).filter((statement) => !ts.isClassDeclaration(statement)),
    []
  )
})

// The default library declares the static type of a host constructor the
// base names directly; a variable of that type may hold anything.
test('reading this.name through a host base constructs nothing, through a variable base it may', () => {
  const direct = reachabilityOf(`class Direct extends Error { static { console.log(this.name) } }
    console.log(typeof Direct)`)
  assert.equal(direct.reachable.classConstructionIsReachable?.(classNamed(direct.file, 'Direct')), false)
  const held = reachabilityOf(`const Base: ErrorConstructor = Error
    class Held extends Base { static { console.log(this.name) } }
    console.log(typeof Held)`)
  assert.equal(held.reachable.classConstructionIsReachable?.(classNamed(held.file, 'Held')), true)
})

// InstanceofOperator calls Symbol.hasInstance before OrdinaryHasInstance, and
// an installed or inherited hook can construct the class through `this`.
test('instanceof makes construction reachable whatever hooks the program declares, typeof does not', () => {
  const constructs = (source: string, use: string) => {
    const { file, reachable } = reachabilityOf(`${source}
      const value: object = {}
      console.log(${use})`)
    return reachable.classConstructionIsReachable?.(classNamed(file, 'Un'))
  }
  for (const source of [
    'class Un { k = 1 }',
    'class Un { k = 1; static [Symbol.hasInstance](_v: unknown): boolean { return false } }',
    `class Un { k = 1 } console.log('hasInstance')`
  ]) {
    assert.equal(constructs(source, 'value instanceof Un'), true, source)
    assert.equal(constructs(source, 'typeof Un'), false, source)
  }
})

test('a decorator in a field initializer is refused when a custom Symbol.hasInstance can construct the class', () => {
  refusedAsDecorator(`${tag}
    class Probe {
      k = @tag class {}
      static [Symbol.hasInstance](_value: unknown): boolean { Reflect.construct(this, []); return false }
    }
    const value: object = {}
    console.log(value instanceof Probe)`)
})

test('a decorator in a field initializer of an uninstantiated generic is refused when its static block constructs it', () => {
  refusedAsDecorator(`${tag}
    class Box<T> { k = @tag class {}; static { Reflect.construct(this, []) } }
    console.log(typeof Box)`)
  const result = compiled(`${tag}
    class Box<T> { k = @tag class {} }
    console.log(typeof Box)`)
  assert.ok(result.certificate, JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }))
})

test('a decorator in a method body of an uninstantiated generic is refused when its own code can call it', () => {
  refusedAsDecorator(`${tag}
    class Box<T> { static { Reflect.construct(this, []) } x = this.m(); m(): number { @tag class K {} return 1 } }
    console.log(typeof Box)`)
  refusedAsDecorator(`${tag}
    class Box<T> { static { this.s() } static s(): void { @tag class K {} } }
    console.log(typeof Box)`)
})
