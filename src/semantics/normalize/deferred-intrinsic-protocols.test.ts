import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { nodeOfOperation } from '../../identity/ids.js'
import { borrowedBuiltinCallBindSourceTransformWithProtocols } from '../borrowed-builtin-call-bind-source-transform.js'
import { runFrontend } from '../frontend.js'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import { linkTransformedCapture } from '../source-transform-capture.js'
import {
  attachDeferredIntrinsicProtocolLedger,
  createDeferredIntrinsicProtocolLedger,
  failedIntrinsicProtocolRequirements,
  intrinsicReplayAcceptance,
  type IntrinsicProtocolRequirement
} from './deferred-intrinsic-protocols.js'
import { createIdentityTable } from './identities.js'
import { indexValueFlow } from './flow/value-flow.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { censusGlobalHostMutations } from './global-host-mutations.js'
import { everyKey, HostMutationTaint, namedKey } from './host-mutation-keys.js'
import { intrinsicStaticMemberIsIntact } from './intrinsic-static-member.js'
import { censusUnresolvableNames } from './unresolvable-names.js'
import { wholeProgram } from './reachability.js'
import { installedProducers } from './producers/installed.js'

test('a closed native singleton membership preserves later effects without permitting an earlier write', () => {
  const entry = resolve('test/fixtures/deferred-intrinsic-protocols.ts')
  const declaration = resolve('test/fixtures/native-singleton-membership.d.ts')
  const options = { target: ts.ScriptTarget.ESNext, types: [] }
  const host = ts.createCompilerHost(options)
  const load = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) => {
    if (resolve(name) === declaration)
      return ts.createSourceFile(name, 'declare const nativeSingleton: { readonly existing: number };', version, true)
    if (resolve(name) === entry)
      return ts.createSourceFile(
        name,
        `export {};
          earlier();
          const present = (during(), "missing" in nativeSingleton);
          later();`,
        version,
        true
      )
    return load(name, version, ...rest)
  }
  const program = ts.createProgram([entry, declaration], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const identities = createIdentityTable(program, checker)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  attachSourceNativeGlobals(
    flow,
    new Map([
      [
        'nativeSingleton',
        {
          declarationName: 'nativeSingleton',
          declarationFileName: declaration,
          initiallyClosedPropertySurface: true,
          nativeSingletonHasNoSidecar: true
        }
      ]
    ])
  )
  const sites = new Map<string, ts.CallExpression>()
  let membership: ts.BinaryExpression | undefined
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) sites.set(node.expression.text, node)
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.InKeyword) membership = node
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(membership && ts.isIdentifier(membership.right))
  const receiver = membership.right
  const symbol = checker.getSymbolAtLocation(receiver)!
  const id = identities.symbolValueDeclarationId(symbol, receiver)!
  const proof = ledger.capture(
    () => sourceValueSessionOf(checker, flow).conditionTruthAt(membership!),
    () => true
  )
  assert.equal(proof.value, false)
  assert.ok(proof.requirements.some((receipt) => receipt.hostSingletonAbsenceObservation?.test === membership))

  const verify = (effect: (taint: HostMutationTaint) => void) => {
    const globalHostMutationTaint = new HostMutationTaint()
    effect(globalHostMutationTaint)
    return failedIntrinsicProtocolRequirements(
      {
        checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      proof.requirements
    )
  }
  assert.equal(verify((taint) => taint.taintSurface(everyKey, sites.get('later'))).length, 0)
  assert.equal(verify((taint) => taint.taintObject(id, everyKey, sites.get('later'))).length, 0)
  for (const phase of ['earlier', 'during', 'unlocated']) {
    const surface = verify((taint) => taint.taintSurface(everyKey, sites.get(phase)))
    assert.ok(
      surface.some((receipt) => receipt.hostSingletonAbsenceObservation),
      phase
    )
    const own = verify((taint) => taint.taintObject(id, everyKey, sites.get(phase)))
    assert.ok(
      own.some((receipt) => receipt.hostSingletonAbsenceObservation),
      phase
    )
  }
  assert.ok(verify((taint) => taint.taintBinding(id)).some((receipt) => receipt.hostSingletonAbsenceObservation))
})

test('intrinsic replay keeps unaffected sites distinct after reversing a linked assignment capture', () => {
  const marker = '@gea-assign-capture-0:'
  const input = 'var copy = Object.assign; first(document); copy({}, props); second(document); untouched(Object.assign);'
  const output = input
    .replace('var copy = Object.assign', `var copy = (/*${marker}initializer*/Object.assign)`)
    .replace('copy({}, props)', `Object./*${marker}0*/assign({}, props)`)
  const parse = (text: string) => {
    const file = ts.createSourceFile('replay.js', text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
    const reads: ts.Identifier[] = []
    const members: ts.PropertyAccessExpression[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && node.text === 'document') reads.push(node)
      if (ts.isPropertyAccessExpression(node) && node.getText(file) === 'Object.assign') members.push(node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    return { file, reads, members }
  }
  const prepared = parse(output)
  linkTransformedCapture(prepared.file, { intrinsic: 'Object', member: 'assign', assignCapture: { marker, calls: 1 } })
  const restored = parse(input)
  const receipt = (location: ts.Node): IntrinsicProtocolRequirement => ({
    intrinsic: 'Object',
    prototypeKeys: { names: ['tag'] },
    location
  })
  const accepts = intrinsicReplayAcceptance([receipt(prepared.reads[0]!), receipt(prepared.members[0]!)])!
  assert.equal(accepts(receipt(restored.reads[0]!)), false)
  assert.equal(accepts(receipt(restored.reads[1]!)), true)
  assert.equal(accepts(receipt(restored.members[0]!)), false, 'the initializer overlaps the edited range')
  assert.equal(accepts(receipt(restored.members[1]!)), true, 'the other member read is untouched')
  assert.equal(accepts(receipt(parse(`${input} extra();`).reads[1]!)), false, 'unmatched prepared text remains conservative')
})

test('intrinsic replay revokes a source transform across Windows resolver and parser paths', () => {
  const entry = 'C:/app/entry.ts'
  const dependency = 'C:\\app\\borrow.ts'
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ESNext, noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.resolveModuleNameLiterals = (imports) =>
    imports.map(() => ({ resolvedModule: { resolvedFileName: dependency, extension: ts.Extension.Ts } }))
  host.getSourceFile = (name, version) =>
    ts.createSourceFile(
      name,
      name === entry ? "import './borrow.js'" : 'export const has = (value: object) => Object.hasOwn(value, "x")',
      version,
      true
    )
  const program = ts.createProgram([entry], options, host)
  const checked = program.getSourceFile(dependency)!
  const source = 'export const has = (value: object) => Object.prototype.hasOwnProperty.call(value, "x")'
  const parsed = ts.createSourceFile(dependency, source, ts.ScriptTarget.ESNext, true)
  assert.equal(checked.fileName, dependency)
  assert.equal(parsed.fileName, 'C:/app/borrow.ts')

  const requirements = (location: ts.SourceFile): IntrinsicProtocolRequirement[] => [
    { intrinsic: 'Object', member: 'hasOwn', location },
    { intrinsic: 'Object', prototypeKeys: { names: ['hasOwnProperty'] }, location },
    { intrinsic: 'Function', prototypeKeys: { names: ['call'] }, location },
    { intrinsic: 'Object', callableOwnKeys: { prototypeMember: 'hasOwnProperty', keys: { names: ['call'] } }, location }
  ]
  const accepts = intrinsicReplayAcceptance(requirements(checked))!
  assert.ok(requirements(parsed).every((requirement) => !accepts(requirement)))
  assert.ok(accepts({ intrinsic: 'Object', member: 'assign', location: parsed }))
  const other = ts.createSourceFile('C:/other/borrow.ts', source, ts.ScriptTarget.ESNext, true)
  assert.ok(requirements(other).every(accepts))
})

test('intrinsic replay distinguishes repeated source sites in identical prepared text', () => {
  const source = 'function first(box) { return box.hasOwnProperty(key) }\nfunction second(box) { return box.hasOwnProperty(key) }'
  const prepared = (text: string) => {
    const file = ts.createSourceFile('replay.js', text, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS)
    const reads: ts.PropertyAccessExpression[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'hasOwnProperty') reads.push(node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    return { file, reads }
  }
  const receipt = (location: ts.Node): IntrinsicProtocolRequirement => ({
    intrinsic: 'Object',
    location,
    prototypeKeys: { names: ['hasOwnProperty'] }
  })
  const original = prepared(source)
  const fileReceipt = (file: ts.SourceFile): IntrinsicProtocolRequirement => ({ intrinsic: 'Object', location: file })
  const markedReceipt = (location: ts.Node): IntrinsicProtocolRequirement => ({
    intrinsic: 'Object',
    member: 'assign',
    location,
    transformedCaptureMarker: 'capture-1'
  })
  const accepts = intrinsicReplayAcceptance([receipt(original.reads[0]!), fileReceipt(original.file), markedReceipt(original.reads[1]!)])!
  const reparsed = prepared(source)
  assert.equal(accepts(receipt(reparsed.reads[0]!)), false)
  assert.equal(accepts(receipt(reparsed.reads[1]!)), true)
  assert.equal(accepts(fileReceipt(reparsed.file)), false)
  assert.equal(accepts(markedReceipt(reparsed.file)), false)

  const shifted = prepared('const inserted = true;\n' + source)
  assert.equal(accepts(receipt(shifted.reads[0]!)), false)
  assert.equal(accepts(receipt(shifted.reads[1]!)), false)
  assert.equal(accepts(fileReceipt(shifted.file)), false)
  assert.equal(accepts(markedReceipt(shifted.reads[0]!)), false)
})

const intact = (
  source: string,
  intrinsic: 'Array' | 'Object' | 'Map' | 'WeakMap' | 'Reflect' | 'JSON' | 'AbsentHostGlobal',
  member?: string,
  absentName?: string,
  implicitObjectPrototype = false,
  startupObservation?: string
): boolean => {
  const entry = resolve('test/fixtures/deferred-intrinsic-protocols.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry)
      ? // The census reads an unplaced value as possibly the global object only
        // where the program put a global object into its data. Several sources
        // below reach a prototype through a receiver typed `any`
        // (`Object.getPrototypeOf([])`), which without that premise cannot be
        // one -- and then the mutation these cases exist to reject is not one.
        ts.createSourceFile(
          name,
          `export {};\nconst globalHolder: { escaped: unknown } = { escaped: null }; globalHolder.escaped = globalThis;\n${source}\nvoid MissingHost;`,
          version,
          true
        )
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  const checker = program.getTypeChecker()
  const identities = createIdentityTable(program, checker)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const globalHostMutationTaint = censusGlobalHostMutations(
    checker,
    identities,
    [file],
    censusUnresolvableNames(checker, [file]),
    new Set(),
    flow
  )
  const last = file.statements.at(-1)
  let location: ts.Node =
    intrinsic === 'AbsentHostGlobal' && last && ts.isExpressionStatement(last) && ts.isVoidExpression(last.expression)
      ? last.expression.expression
      : file
  if (startupObservation) {
    const visit = (node: ts.Node): ts.Node | undefined =>
      ts.isExpression(node) && node.getText(file) === startupObservation ? node : ts.forEachChild(node, visit)
    const observation = visit(file)
    assert.ok(observation)
    location = observation
  }
  return (
    failedIntrinsicProtocolRequirements(
      {
        checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
      },
      [
        {
          intrinsic,
          ...(member === undefined ? {} : { member }),
          ...(absentName === undefined ? {} : { prototypeKeys: { names: [absentName] }, prototypeAbsentNames: [absentName] }),
          ...(implicitObjectPrototype ? { implicitObjectPrototype: true as const } : {}),
          ...(startupObservation ? { implicitObjectPrototypeObserverFlow: flow } : {}),
          location
        }
      ]
    ).length === 0
  )
}

test('an absent host binding must stay absent from the global surface', () => {
  assert.equal(intact('', 'AbsentHostGlobal'), true)
  assert.equal(intact('(globalThis as any).MissingHost = {};', 'AbsentHostGlobal'), false)
  assert.equal(intact('(globalThis as any).OtherHost = {};', 'AbsentHostGlobal'), true)
})

test('final absence discharge excludes inherited builtins and keys added through prototype mutation', () => {
  assert.equal(intact('', 'Object', undefined, 'inspect'), true)
  for (const key of ['hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', '__defineGetter__', '__lookupSetter__'])
    assert.equal(intact('', 'Object', undefined, key), false, key)
  assert.equal(intact('(Object.prototype as any).inspect = function() {};', 'Object', undefined, 'inspect'), false)
})

test('ordinary literal prototype observations use the primordial object even when the public binding changes', () => {
  const replacement = '(globalThis as any).Object = function Replacement() {};'
  assert.equal(intact(replacement, 'Object', undefined, 'vendorKey'), false)
  assert.equal(intact(replacement, 'Object', undefined, 'vendorKey', true), true)
  assert.equal(intact('(Object.prototype as any).vendorKey = true;', 'Object', undefined, 'vendorKey', true), false)
  assert.equal(intact('(Object.prototype as any).other = true;', 'Object', undefined, 'vendorKey', true), true)
})

test('a private synchronous startup observation precedes only later prototype effects', () => {
  const lookup = 'const record = {}; function lookup() { return record.vendorKey; }'
  const effect = 'const key: any = JSON.parse(input); (Object.prototype as any)[key] = true;'
  const declaration = 'declare const input: string;'
  const admits = (source: string): boolean => intact(declaration + source, 'Object', undefined, 'vendorKey', true, 'record.vendorKey')
  assert.equal(admits(lookup + 'const observed = lookup();' + effect), true)
  assert.equal(admits(lookup + 'function forward() { return lookup(); } const observed = forward();' + effect), true)
  assert.equal(admits(lookup + 'for (let i = 0; i < 2; i++) lookup();' + effect), true)
  assert.equal(admits(lookup + 'for (let i = 0; i < 2; i++) { lookup(); ' + effect + ' }'), false)
  assert.equal(admits(lookup + 'for (let i = 0; i < 2; i++) { await input; lookup(); }' + effect), false)
  assert.equal(admits(lookup + effect + 'const observed = lookup();'), false)
  // The receiver's allocation executes early, but the eventual lookup does not.
  assert.equal(intact(declaration + lookup + effect + 'lookup();', 'Object', undefined, 'vendorKey', true, '{}'), false)
  assert.equal(admits(lookup + 'const observed = lookup();' + effect + 'lookup();'), false)
  assert.equal(admits(lookup + 'const observed = lookup();' + effect + 'export { lookup };'), false)
  assert.equal(
    admits(lookup + 'const observed = lookup();' + effect + 'declare function retain(callback: unknown): void; retain(lookup);'),
    false
  )
  assert.equal(admits(lookup + 'function before() { ' + effect + ' } const observed = (before(), lookup());'), false)
  assert.equal(admits(lookup + 'async function later() { return lookup(); } const observed = later();' + effect), false)
})

test('a returned constructor declaration orders its effects at its first possible observation', () => {
  const check = (assembly: string, beforeRead = '') =>
    intact(
      `declare function expose(value: unknown): void;
       function make() {
         function Event() { (Object.prototype as any).vendorKey = true; }
         ${assembly}
         return Event;
       }
       const Event = make();
       ${beforeRead}
       const record = {};
       const observed = record.vendorKey;
       new Event();`,
      'Object',
      undefined,
      'vendorKey',
      true,
      'record.vendorKey'
    )
  const ordinary = 'Object.assign(Event.prototype, { install: function () {} });'
  assert.equal(check(''), true)
  assert.equal(check(ordinary), true)
  assert.equal(check(ordinary, 'new Event();'), false)
  assert.equal(check(ordinary, 'expose(Event);'), false)
  assert.equal(check('expose(Event.prototype);'), false)
  assert.equal(check('Object.defineProperty(Object.prototype, "install", { set() { new this.constructor(); } }); ' + ordinary), false)
})

test('a static method capture keeps its original function across located later slot writes', () => {
  const check = (before: string, after: string) => {
    const entry = resolve('test/fixtures/deferred-intrinsic-protocols.ts')
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) =>
      resolve(name) === entry
        ? ts.createSourceFile(
            name,
            `export {}; function replacement(target: object) { return target; } ${before} const captured = Object.assign; ${after}`,
            version,
            true
          )
        : read(name, version, ...rest)
    const program = ts.createProgram([entry], options, host)
    const file = program.getSourceFile(entry)!
    const checker = program.getTypeChecker()
    const identities = createIdentityTable(program, checker)
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const taint = censusGlobalHostMutations(checker, identities, [file], censusUnresolvableNames(checker, [file]), new Set(), flow)
    const capture = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'captured')?.initializer
    assert.ok(capture && ts.isPropertyAccessExpression(capture))
    const owner = checker.getSymbolAtLocation(capture.expression)
    const member = checker.getSymbolAtLocation(capture.name)
    assert.ok(owner && member)
    const ownerId = identities.symbolValueDeclarationId(owner, capture)
    const memberId = identities.symbolDeclarationId(member)
    assert.ok(ownerId && memberId)
    const context = {
      checker,
      identities,
      globalHostMutationTaint: taint,
      isStandardLibraryDeclaration: (declaration: ts.Declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    }
    return {
      taint,
      ownerId,
      memberId,
      file,
      ordered: (order: (site: ts.Node, argumentOnly?: true) => boolean) =>
        intrinsicStaticMemberIsIntact(context, owner, member, capture, undefined, order),
      captured: () => intrinsicStaticMemberIsIntact(context, owner, member, capture, flow),
      direct: () => intrinsicStaticMemberIsIntact(context, owner, member, capture)
    }
  }
  const write = 'Object.assign = replacement;'
  const later = check('', write)
  assert.equal(later.captured(), true)
  assert.equal(later.direct(), false)
  assert.ok(later.taint.objectNamedSitesOf(later.ownerId, 'assign')?.size)
  assert.ok(later.taint.objectWildcardSitesOf(later.memberId)?.size)
  later.taint.taintObject(later.memberId, everyKey)
  assert.equal(later.captured(), false)

  const unlocatedOwner = check('', write)
  unlocatedOwner.taint.taintObject(unlocatedOwner.ownerId, namedKey('assign'))
  assert.equal(unlocatedOwner.captured(), false)
  assert.equal(check(write, '').captured(), false)
  assert.equal(check('function replace() {' + write + '} replace();', '').captured(), false)
  assert.equal(check('', 'Object.defineProperty(Object, "assign", { value: replacement });').captured(), true)

  const argument = check('', 'captured({}, {});')
  const statement = argument.file.statements.at(-1)!
  assert.ok(ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
  const call = statement.expression
  const onlyArgument = (site: ts.Node, argumentOnly?: true) => site === call && argumentOnly === true
  argument.taint.taintArgumentWildcard(argument.ownerId, call)
  assert.equal(argument.ordered(onlyArgument), true)
  argument.taint.taintObject(argument.memberId, everyKey, call)
  assert.equal(argument.ordered(onlyArgument), false)
  const mixed = check('', 'captured({}, {});')
  const mixedStatement = mixed.file.statements.at(-1)!
  assert.ok(ts.isExpressionStatement(mixedStatement) && ts.isCallExpression(mixedStatement.expression))
  mixed.taint.taintArgumentWildcard(mixed.ownerId, mixedStatement.expression)
  mixed.taint.taintObject(mixed.ownerId, everyKey, mixedStatement.expression)
  assert.equal(
    mixed.ordered((_site, argumentOnly) => argumentOnly === true),
    false
  )
})

test('native result absence requires a disjoint witness for every unresolved direct write', () => {
  const check = (writes: string, cover: (site: ts.Node) => boolean, siteless = false, declaredPresence?: boolean) => {
    const entry = resolve('test/fixtures/deferred-intrinsic-protocols.ts')
    const declarationFileName = resolve('test/fixtures/deferred-intrinsic-host.d.ts')
    const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
    const host = ts.createCompilerHost(options)
    const read = host.getSourceFile.bind(host)
    host.getSourceFile = (name, version, ...rest) => {
      if (resolve(name) === entry)
        return ts.createSourceFile(name, `export {}; const result = nativeRoot.make(); const unrelated: {} = {}; ${writes}`, version, true)
      if (resolve(name) === declarationFileName)
        return ts.createSourceFile(
          name,
          `interface NativeResult { readonly name: string; ${declaredPresence === undefined ? '' : 'readonly ref?: undefined'} }
             interface NativeRoot {
               /** @gea-host-fresh-ordinary-result */
               make(): NativeResult
             }
             declare const nativeRoot: NativeRoot; declare const key: string;`,
          version,
          true
        )
      return read(name, version, ...rest)
    }
    const program = ts.createProgram([entry, declarationFileName], options, host)
    const checker = program.getTypeChecker()
    const file = program.getSourceFile(entry)!
    const files = [file, program.getSourceFile(declarationFileName)!]
    const identities = createIdentityTable(program, checker)
    const call = file.statements.find(ts.isVariableStatement)?.declarationList.declarations[0]?.initializer
    assert.ok(call && ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression))
    const location = call.expression.expression
    assert.ok(ts.isIdentifier(location))
    const binding = checker.getSymbolAtLocation(location)!
    const taint = censusGlobalHostMutations(
      checker,
      identities,
      files,
      censusUnresolvableNames(checker, files),
      new Set([identities.symbolValueDeclarationId(binding, location)!]),
      indexValueFlow(checker, [file], wholeProgram)
    )
    if (siteless) taint.unresolvedMemberWrites.add('ref')
    const sites = taint.unresolvedMemberWriteSites.get('ref')
    const receipt: IntrinsicProtocolRequirement = {
      intrinsic: 'HostGlobal',
      hostGlobalBinding: {
        declarationName: 'nativeRoot',
        declarationFileName,
        resultsInitiallyClosedPropertySurface: ['make'],
        ...(declaredPresence === undefined ? {} : { resultPropertyPresence: { make: new Map([['ref', declaredPresence]]) } })
      },
      member: 'make',
      hostAbsentMember: 'ref',
      hostAbsentMemberDisjointWrites: new Set([...(sites ?? [])].filter(cover)),
      location
    }
    const failed = failedIntrinsicProtocolRequirements(
      {
        checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
      },
      [receipt]
    )
    return { admitted: failed.length === 0, receipt, sites }
  }
  const cover = (site: ts.Node): boolean => site.getText() === 'unrelated.ref'
  assert.equal(check('', cover).admitted, true)
  const disjoint = check('unrelated.ref = 1;', cover)
  assert.equal(disjoint.sites?.size, 1)
  assert.equal(disjoint.admitted, true)
  assert.equal(check('unrelated.ref = 1; result.ref = 2;', cover).admitted, false)
  assert.equal(check('Object.defineProperty(unrelated, "ref", { value: 1 });', () => true).admitted, false)
  assert.equal(check('globalThis[key] = 1;', cover).admitted, false)
  assert.equal(check('', cover, true).admitted, false)
  // An authenticated carrier can omit a member its declaration spells as
  // optional undefined. A direct write to the real result revokes that fact.
  assert.equal(check('', cover, false, false).admitted, true)
  assert.equal(check('', cover, false, true).admitted, false)
  assert.equal(check('result.ref = 1;', cover, false, false).admitted, false)
  assert.equal(check('Object.defineProperty(result, "ref", { value: 1 });', cover, false, false).admitted, false)

  const ledger = createDeferredIntrinsicProtocolLedger()
  const proof = ledger.capture(() => ledger.include([disjoint.receipt, { ...disjoint.receipt, hostAbsentMemberDisjointWrites: new Set() }]))
  assert.equal(proof.requirements.length, 2)
})

test('JSON observation obligations reject member replacement and inherited serialization hooks', () => {
  assert.equal(intact('', 'JSON', 'stringify'), true)
  assert.equal(intact('JSON.stringify = () => "changed";', 'JSON', 'stringify'), false)
  assert.equal(intact('const alias = JSON; alias.stringify = () => "changed";', 'JSON', 'stringify'), false)
  assert.equal(intact('delete (JSON as any).stringify;', 'JSON', 'stringify'), false)
  assert.equal(intact('Object.assign(JSON, { stringify() { return "changed"; } });', 'JSON', 'stringify'), false)
  assert.equal(intact('Object.defineProperty(JSON, "stringify", { get() { return () => "changed"; } });', 'JSON', 'stringify'), false)
  assert.equal(
    intact('const alias = JSON; Reflect.defineProperty(alias, "stringify", { value: () => "changed" });', 'JSON', 'stringify'),
    false
  )
  assert.equal(intact('JSON.parse = () => null;', 'JSON', 'stringify'), true)
  assert.equal(intact('const JSON = { stringify() { return "local"; } };', 'JSON', 'stringify'), false)
  assert.equal(intact('', 'Object', undefined, 'toJSON'), true)
  assert.equal(intact('(Object.prototype as any).toJSON = function() { return this; };', 'Object', undefined, 'toJSON'), false)
})

test('only accepted inference captures retain protocol obligations and later scopes replace earlier rounds', () => {
  const ledger = createDeferredIntrinsicProtocolLedger()
  const location = ts.createSourceFile('input.ts', '0', ts.ScriptTarget.ES2022, true)
  assert.equal(ledger.require('Array', location), false)
  assert.equal(
    ledger.guard(() => ledger.require('Array', location), Boolean),
    false
  )
  const attempt = ledger.capture(() => {
    ledger.guard(() => {
      ledger.require('Map', location)
      return false
    }, Boolean)
    ledger.guard(() => ledger.require('Array', location), Boolean)
    ledger.require('Array', location)
    return true
  })
  assert.deepEqual(
    attempt.requirements.map((item) => item.intrinsic),
    ['Array']
  )
  const keys = ledger.capture(() => {
    ledger.requireMember('Object', 'keys', location)
    ledger.requireMember('Object', 'keys', location)
    ledger.requireMember('Object', 'values', location)
    ledger.requireMember('Object', 'keys', location)
  })
  assert.deepEqual(
    keys.requirements.map((item) => item.member),
    ['keys', 'values']
  )
  assert.deepEqual(ledger.requirements(), [])
  ledger.replace('parameters', attempt.requirements)
  assert.equal(ledger.requirements().length, 1)
  ledger.replace('parameters', [])
  assert.deepEqual(ledger.requirements(), [])
  assert.throws(() =>
    ledger.capture(() => {
      ledger.require('Object', location)
      throw new Error('failed candidate')
    })
  )
  assert.equal(ledger.require('Array', location), false)
})

test('static well-known intrinsic members use the authenticated symbol and canonical mutation key', () => {
  assert.equal(intact('const queue = []; queue.splice(0, 1);', 'Array', '@@species'), true)
  assert.equal(intact('', 'Map', '@@species'), true)
  assert.equal(intact('', 'Array', '@@iterator'), false)
  assert.equal(
    intact(
      'function use(Symbol: unknown) { const queue = []; queue.splice(0, 1); }',
      'Array',
      '@@species',
      undefined,
      false,
      'queue.splice(0, 1)'
    ),
    true
  )
  for (const source of [
    'Object.defineProperty(Array, Symbol.species, { value: () => [] });',
    'Reflect.defineProperty(Array, Symbol.species, { value: () => [] });',
    'const queue = []; const Constructor = queue.constructor; Object.defineProperty(Constructor, Symbol.species, { value: () => [] });'
  ]) {
    assert.equal(intact(source, 'Array', '@@species'), false, source)
  }
})

test('final mutation census preserves closed intrinsic operations but rejects direct and indirect prototype mutations', () => {
  assert.equal(intact('const a = []; a.push(1); const b = a.slice(0); b[0] = 2;', 'Array'), true)
  assert.equal(intact('const value = {}; value.target = 1; delete value.target;', 'Object'), true)
  assert.equal(
    intact('declare function external(value: unknown): void; function forward(value) { external(value) }; forward(1);', 'Array'),
    true
  )
  for (const source of [
    'Array.prototype.slice = function () { return [] };',
    'Array = function () { return [] } as any;',
    'globalThis.Array = function () { return [] } as any;',
    'const sibling = []; const Constructor = sibling.constructor; Object.defineProperty(Constructor, Symbol.species, {value: function(){return []}});',
    'const sibling = []; const Constructor = sibling.constructor; Object.defineProperty(Constructor.prototype, "slice", {value: function(){return []}});',
    'declare function external(value: unknown): void; function expose(Array: unknown) { external([]) }; expose(null);',
    'const prototype = Array.prototype; prototype.slice = function () { return [] };',
    'Object.defineProperty(Object.getPrototypeOf([]), "slice", {value: () => []});',
    'Reflect.defineProperty(Reflect.getPrototypeOf([]), "slice", {value: () => []});',
    'Object.defineProperty(Array, Symbol.species, {value: function(){return []}});',
    'const Constructor = Array; Object.defineProperty(Constructor, Symbol.species, {value: function(){return []}});',
    'const {Array: Constructor} = globalThis; Object.defineProperty(Constructor, Symbol.species, {value: function(){return []}});',
    'declare function external(value: unknown): void; external(Array);',
    'declare function external(value: unknown): void; external(Object.getPrototypeOf([]));'
  ])
    assert.equal(intact(source, 'Array'), false, source)
  for (const source of [
    'Object.defineProperty(Object.getPrototypeOf({}), "target", {set(value) {}});',
    'Reflect.defineProperty(Reflect.getPrototypeOf({}), "target", {set(value) {}});',
    'declare function external(value: unknown): void; external(Reflect.getPrototypeOf({}));'
  ])
    assert.equal(intact(source, 'Object'), false, source)
})

test('authenticated prototype receivers retain identity despite open library prototype types', () => {
  for (const source of [
    'Object.prototype.toString.call([]);',
    'Object.prototype.toString.call(/x/);',
    'const Constructor = Object; Constructor.prototype.toString.call([]);',
    'const prototype: Object = Object.prototype; prototype.toString.call([]);',
    'Date.prototype.getTime.call(new Date());'
  ])
    assert.equal(intact(source, 'Object'), true, source)
  for (const source of [
    'declare function external(value: unknown): string; Object.prototype.toString = external; Object.prototype.toString.call([]);',
    'declare function external(value: unknown): string; Function.prototype.call = external as any; Object.prototype.toString.call([]);'
  ])
    assert.equal(intact(source, 'Array'), false, source)
})

test('opaque sibling native instances expose inherited prototypes through aliases, containers, fields and call frames', () => {
  for (const [intrinsic, value] of [
    ['Array', '[]'],
    ['Map', 'new Map()'],
    ['WeakMap', 'new WeakMap()']
  ] as const) {
    for (const body of [
      `const sibling = ${value}; external(sibling);`,
      `const sibling = ${value}; const holder = {nested:{sibling}}; external(holder);`,
      `function make() { return ${value} }; external(make());`,
      `function forward(value: unknown) { external(value) }; forward(${value});`,
      `class Holder { field = ${value} }; external(new Holder());`
    ])
      assert.equal(intact(`declare function external(value: unknown): void; ${body}`, intrinsic), false, body)
  }
  assert.equal(intact('declare function external(value: unknown): void; external(JSON.parse("[]"));', 'Array'), false)
  assert.equal(
    intact('declare function host(): number[]; declare function external(value: unknown): void; external(host());', 'Array'),
    false
  )
  assert.equal(intact('declare function external(value: unknown): void; external(1);', 'Object'), false)
})

test('opaque source callable and object consumers can reach actual returned and overwritten native values', () => {
  for (const body of [
    'function make() {return []}; external(make);',
    'const make = () => []; external(make);',
    'class Holder { make() { return [] } }; external(new Holder());',
    'class Holder { field = 1; constructor() { (this as any).field = [] } }; external(new Holder());',
    'class Holder { field = 1; constructor() { this.field = [] as any } }; external(new Holder());',
    'class Holder { field = 1 }; const held = new Holder(); (held as any).field = []; external(held);'
  ])
    assert.equal(intact(`declare function external(value: unknown): void; ${body}`, 'Array'), false, body)
})

test('native collection entries are reachable contents without becoming own properties', () => {
  for (const body of [
    'const values = new Map(); values.set(1, []); external(values);',
    'const values = new Map(); values.set([], 1); external(values);',
    'const values = new WeakMap(); values.set({}, []); external(values);',
    'class Holder { values = new Map(); constructor() { this.values.set(1, []) } }; external(new Holder());',
    'declare function host(): Map<number, number[]>; external(host());'
  ])
    assert.equal(intact(`declare function external(value: unknown): void; ${body}`, 'Array'), false, body)
  assert.equal(intact('const values = new Map(); values.set(1, []); Object.assign(globalThis, values);', 'Array'), true)
})

test('opaque reachability retains prototypes through copies without treating inherited members as copied own properties', () => {
  for (const body of [
    'const copy = Object.assign({}, {values: []}); external(copy);',
    'const copy = {...{values: []}}; external(copy);',
    'const copy = Object.assign({}, {make: () => []}); external(copy);',
    'const values = new Map(); values.set(1, []); const holder = {values}; external(holder);'
  ])
    assert.equal(intact(`declare function external(value: unknown): void; ${body}`, 'Array'), false, body)
  for (const body of [
    'Object.assign(globalThis, []);',
    'const values = new Map(); values.set(1, []); Object.assign(globalThis, {...values});'
  ])
    assert.equal(intact(body, 'Array'), true, body)
  assert.equal(
    intact('declare function external(value: unknown): void; external({});', 'Object', 'defineProperty'),
    false,
    'opaque code can replace a static member through value.constructor'
  )
  assert.equal(intact('Object.assign(globalThis, {});', 'Object', 'defineProperty'), true)
})

test('a fixed namespace write does not become an effect on an indirect call argument', () => {
  const source = `
    declare const callback: any;
    const receiver = { run: callback };
    receiver.run({});
    Error.privateTrace = undefined;
  `
  assert.equal(intact(source, 'Object', undefined, 'privateTrace'), true)
  assert.equal(intact(source.replace('Error.privateTrace', 'callback.privateTrace'), 'Object', undefined, 'privateTrace'), false)
  assert.equal(
    intact(
      source.replace('Error.privateTrace', 'Error = Object.prototype as any; Error.privateTrace'),
      'Object',
      undefined,
      'privateTrace'
    ),
    false
  )
})

test('solved bulk keys preserve empty copies and revoke trust for source fields and unknown descriptors', () => {
  assert.equal(intact('const values = new Map(); values.set(1, []); Object.assign(Array.prototype, values);', 'Array'), true)
  const install = `
    function installPrototype() {
      function Item() {}
      Object.assign(Item.prototype, { inspect() {} });
      return Item;
    }
    const Item = installPrototype();
  `
  assert.equal(intact(install, 'Object', undefined, 'inspect'), true)
  assert.equal(
    intact(install.replace('Object.assign(Item.prototype', 'Object.assign(Object.prototype'), 'Object', undefined, 'inspect'),
    false
  )
  const constructor = `
    function Parent() {}
    function Child() {}
    const prototype = (Child.prototype = new Parent());
    Object.assign(prototype, { inspect() {} });
  `
  assert.equal(intact(constructor, 'Object', undefined, 'inspect'), true)
  assert.equal(intact(constructor.replace('Parent() {}', 'Parent() { return Object.prototype }'), 'Object', undefined, 'inspect'), false)
  for (const source of [
    'class Patch { slice = () => [] }; Object.assign(Array.prototype, new Patch());',
    'const patch = {slice: () => []}; Object.assign(Array.prototype, {...patch});',
    'declare const descriptors: PropertyDescriptorMap; Object.defineProperties(Object, descriptors);',
    'class Patch { [Symbol.iterator] = () => [] }; Object.assign(Array.prototype, new Patch());'
  ])
    assert.equal(intact(source, source.includes('descriptors') ? 'Object' : 'Array'), false, source)
})

test('static member obligations authenticate their own identities independently from prototypes', () => {
  assert.equal(intact('', 'Object', 'defineProperty'), true)
  assert.equal(intact('', 'Reflect', 'defineProperty'), true)
  assert.equal(intact('(Object.prototype as any).extra = 1;', 'Object', 'prototype'), true)
  assert.equal(intact('(Array.prototype as any).extra = 1;', 'Array', 'prototype'), true)
  for (const source of [
    'Object.defineProperty = (() => ({})) as any;',
    'const object = Object; object.defineProperty = (() => ({})) as any;',
    'Reflect.defineProperty(Object, "defineProperty", {value: () => ({})});'
  ])
    assert.equal(intact(source, 'Object', 'defineProperty'), false, source)
  assert.equal(intact('Reflect.defineProperty = (() => true) as any;', 'Reflect', 'defineProperty'), false)
  assert.equal(intact('const Object = {defineProperty(){}};', 'Object', 'defineProperty'), false)
  const ledger = createDeferredIntrinsicProtocolLedger()
  const location = ts.createSourceFile('input.ts', '', ts.ScriptTarget.ES2022, true)
  const attempt = ledger.capture(() => {
    ledger.require('Object', location)
    ledger.requireMember('Object', 'defineProperty', location)
    ledger.requireMember('Object', 'defineProperty', location)
    ledger.requireMember('Reflect', 'defineProperty', location)
  })
  assert.equal(attempt.requirements.length, 3)
  assert.equal(ledger.requireMember('Object', 'defineProperty', location), false)
})

test('fixed Array and Object prototype identities survive object writes but require stock bindings', () => {
  for (const intrinsic of ['Array', 'Object'] as const) {
    const write = `declare function unknown(value: unknown): void; unknown(${intrinsic}.prototype);`
    assert.equal(intact(write, intrinsic, 'prototype'), true)
    assert.equal(intact(write, intrinsic, undefined, 'unusedMember'), false)
    assert.equal(intact(`Reflect.defineProperty(${intrinsic}, "prototype", { value: {} });`, intrinsic, 'prototype'), true)
    assert.equal(intact(`const ${intrinsic} = { prototype: {} };`, intrinsic, 'prototype'), false)
    assert.equal(intact(`(globalThis as any).${intrinsic} = function Replacement() {};`, intrinsic, 'prototype'), false)
  }
})
test('a rejected receipt triggers inference fallback and remains visible if the caller insists', () => {
  const location = ts.createSourceFile('replay.ts', 'Object.assign({}, source)', ts.ScriptTarget.ES2022, true)
  const ledger = createDeferredIntrinsicProtocolLedger((requirement) => requirement.member !== 'assign')
  const proof = ledger.capture(() => ledger.guard(() => ledger.requireMember('Object', 'assign', location), Boolean))
  assert.equal(proof.value, false)
  assert.deepEqual(proof.requirements, [])
  const mandatory = ledger.capture(() => {
    ledger.requireMember('Object', 'assign', location)
    return true
  })
  assert.equal(mandatory.requirements[0]?.member, 'assign')
})

test('frontend replay restores a borrowed own query in a resolved dependency if Object.hasOwn is replaced', () => {
  const entry = resolve('test/fixtures/replay-entry.ts')
  const dependency = resolve('test/fixtures/replay-borrow.ts')
  const source = `Object.hasOwn = () => false
    export const has = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key)`
  let rewrites = 0
  const result = runFrontend({
    rootFileNames: [entry],
    projectFileName: null,
    statedModuleSet: true,
    producers: installedProducers(() => []),
    moduleResolution: new Map([[entry, new Map([['./borrow.js', dependency]])]]),
    sourceOverlay: new Map([
      [entry, "import { has } from './borrow.js'; export const value = has({ kept: 1 }, 'kept')"],
      [dependency, source]
    ]),
    sourceTransforms: [
      (input) => {
        const rewrite = borrowedBuiltinCallBindSourceTransformWithProtocols(input)
        if (rewrite) rewrites++
        return rewrite
      }
    ]
  })
  assert.ok(rewrites >= 2)
  assert.deepEqual(result.checkerDiagnostics, [])
  const spellings = [...result.graph.operations.values()].map((operation) => result.textOfNode(nodeOfOperation(operation.id)))
  assert.ok(spellings.some((text) => text?.includes('Object.prototype.hasOwnProperty.call(value, key)')))
  assert.ok(spellings.some((text) => text?.includes('Object.hasOwn = () => false')))
  assert.ok(!spellings.some((text) => text?.includes('Object.hasOwn(')))
})

test('frontend replay restores source when a selected rewrite loses its intrinsic', () => {
  const file = resolve('test/fixtures/normalization-replay-entry.ts')
  const original = 'Object.assign = function <T>(target: T): T { return target }; export const value = 7;'
  let attempts = 0
  const result = runFrontend({
    rootFileNames: [file],
    projectFileName: null,
    statedModuleSet: true,
    producers: installedProducers(() => []),
    sourceOverlay: new Map([[file, original]]),
    sourceTransforms: [
      ({ fileName, text }) => {
        if (resolve(fileName) !== file) return null
        attempts++
        return { protocolVersion: 1, text: text.replace('value = 7', 'value = 8'), protocols: [{ intrinsic: 'Object', member: 'assign' }] }
      }
    ]
  })
  assert.ok(attempts >= 2)
  assert.ok(!result.checkerDiagnostics.some((diagnostic) => diagnostic.id.startsWith('intrinsic-protocol/')))
  const spellings = [...result.graph.operations.values()].map((operation) => result.textOfNode(nodeOfOperation(operation.id)))
  assert.ok(spellings.some((text) => text === '7' || text?.includes('value = 7')))
  assert.ok(!spellings.some((text) => text === '8' || text?.includes('value = 8')))
})
