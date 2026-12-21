import assert from 'node:assert/strict'
import test from 'node:test'
import type { ConversionNode } from '../conversion/algebra.js'
import type { NativeFieldViewPlan } from '../conversion/native-field-view.js'
import type { RecordViewPlan } from '../conversion/record-view.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { ClassLayout } from '../projection/classes.js'
import type { DeclarationId, FunctionId } from '../identity/ids.js'
import { nativeFieldViewDomainsOf, nativeFieldViewOpenWriteHomesOf, nativeFieldViewPlansByTargetOf } from './native-field-view-domains.js'

const text: Representation = { kind: 'string' }
const number: Representation = { kind: 'scalar', domain: 'number' }
const record = (shapeId: string, value: Representation): Extract<Representation, { kind: 'record' }> => ({
  kind: 'record',
  shapeId,
  ownership: 'shared-refcount',
  accessors: [],
  fields: [{ key: 'shown', value, required: true }]
})
const route = (
  source: ReturnType<typeof record>,
  target: ReturnType<typeof record>,
  read: Representation,
  write: Representation | null = read
): ConversionNode => {
  const view: Extract<RecordViewPlan, { kind: 'fields' }> = {
    kind: 'fields',
    source,
    target,
    indexes: [],
    expando: false,
    fields: [
      {
        field: target.fields[0]!,
        read: source.fields[0]
          ? { kind: 'held', held: source.fields[0] }
          : { kind: 'record-accessor', getter: source.accessors[0]!.getter!, setter: null, value: read, write }
      }
    ]
  }
  const domain: NativeFieldViewPlan = { source, target, fields: [{ key: 'shown', read, write }] }
  return {
    id: `${source.shapeId}->${target.shapeId}`,
    source,
    target,
    capability: {
      kind: 'static',
      materializer: {
        id: 'installed-view',
        domain: 'installed-view',
        allocates: true,
        nativeFieldViewProtocol: 'live',
        recordView: { source, target, view, leaves: new Map(), methods: [], fieldViews: new Map([[view, domain]]) }
      }
    }
  }
}

test('installed native descriptors retain their physical carriers independently of callable escape facts', () => {
  const source = record('actual', number)
  const target = record('public', text)
  const domain = nativeFieldViewDomainsOf([route(source, target, number)], null, () => null)
  assert.deepEqual(domain.fieldsOf(target)?.get('shown'), [
    { read: text, write: text },
    { read: number, write: number }
  ])
  assert.equal(domain.fieldsOf(record('uninstalled', text)), null)
  assert.equal(domain.fieldsOf({ ...target, ownership: 'owned' }), null)
})

test('chained native descriptors include immediate and inherited allocation routes with setter absence intact', () => {
  const getter = 'getter' as FunctionId
  const source = { ...record('actual', number), fields: [], accessors: [{ key: 'shown', getter, setter: null, value: number }] }
  const first = record('first', text)
  const second = record('second', text)
  const domain = nativeFieldViewDomainsOf([route(source, first, number, null), route(first, second, text)], null, (id) =>
    id === getter ? { receiver: source, parameters: [], restFrom: null, result: number } : null
  )
  assert.deepEqual(domain.fieldsOf(second)?.get('shown'), [
    { read: text, write: text },
    { read: number, write: null }
  ])
})

test('an intermediate public shape preserves descriptors for source keys it does not declare', () => {
  const source = { ...record('actual', text), fields: [...record('actual', text).fields, { key: 'hidden', value: number, required: true }] }
  const first = record('first', text)
  const second = record('second', text)
  const domain = nativeFieldViewDomainsOf([route(source, first, text), route(first, second, text)], null, () => null)
  assert.deepEqual(domain.fieldsOf(second)?.get('hidden'), [{ read: number, write: number }])
})

test('ordinary native union arms have physical descriptors; a dynamic arm reads through its own Value', () => {
  const source = record('actual', text)
  const target = record('public', text)
  const domain = nativeFieldViewDomainsOf([route(source, target, text)], null, () => null)
  const union: Representation = {
    kind: 'tagged-union',
    arms: [target, record('other', text)].map((value, ordinal) => ({
      tag: String(ordinal),
      semanticType: String(ordinal) as never,
      runtimeDiscriminator: { kind: 'carrier' },
      value
    }))
  }
  assert.ok(domain.fieldsOf(union)?.get('shown'))
  const opaque: Representation = {
    ...union,
    arms: [
      ...union.arms,
      {
        tag: 'opaque',
        semanticType: 'opaque' as never,
        runtimeDiscriminator: { kind: 'carrier' },
        value: { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
      }
    ]
  }
  // The `dynamic` arm invents no descriptor: it is flagged as its own
  // [[Get]], beside the object arms' unchanged physical routes.
  assert.deepEqual(domain.fieldsOf(opaque)?.get('shown'), [
    ...domain.fieldsOf(union)!.get('shown')!,
    { read: { kind: 'dynamic', reason: 'declared-any-never-narrowed' }, write: null, dynamicGet: true }
  ])
  const onlyDynamic: Representation = { ...union, arms: [opaque.arms[2]!, { ...opaque.arms[2]!, tag: 'again' }] }
  assert.equal(domain.fieldsOf(onlyDynamic), null, 'a union of dynamic arms has no live view to read')
})

test('a key one union arm stores is a per-arm union with a certified absence for the plain arms', () => {
  const source = record('actual', text)
  const target = record('public', text)
  const convertible: Extract<Representation, { kind: 'record' }> = {
    ...record('convertible', text),
    fields: [...record('convertible', text).fields, { key: 'toLog', value: number, required: true }]
  }
  const declaration = 'Started' as DeclarationId
  const instance: Representation = { kind: 'class-ref', declaration, shapeId: 'Started', ancestors: [], ownership: 'shared-refcount' }
  const layout: ClassLayout = {
    declaration,
    base: null,
    nativeBase: null,
    construct: null,
    instance,
    constructor: null,
    fields: [],
    fieldOwnership: [],
    methods: [],
    accessors: [],
    staticFields: [],
    staticMethods: [],
    staticAccessors: [],
    name: 'Started',
    length: 0,
    nativeStorage: { fields: [{ key: 'shown', value: text, required: true }], omittedOverlays: [] }
  }
  const classes = new Map([[declaration, layout]])
  const domain = nativeFieldViewDomainsOf([route(source, target, text)], null, () => null, classes)
  const arm = (value: Representation, ordinal: number) => ({
    tag: String(ordinal),
    semanticType: String(ordinal) as never,
    runtimeDiscriminator: { kind: 'carrier' as const },
    value
  })
  const union: Representation = { kind: 'tagged-union', arms: [target, instance, convertible].map(arm) }
  const absent = { read: { kind: 'undefined' }, write: null, originalAbsent: true }
  assert.deepEqual(domain.fieldsOf(union)?.get('toLog'), [absent, { read: number, write: number }])
  assert.equal(
    domain
      .fieldsOf(union)
      ?.get('shown')
      ?.some((route) => route.originalAbsent === true),
    false,
    'a key every arm stores has no absence'
  )
  // A class member, an index signature, or a view source that may hold the
  // key is no proof of absence: the key is dropped exactly as before.
  const method = new Map([[declaration, { ...layout, methods: [{ key: 'toLog', callable: null } as never] }]])
  assert.equal(
    nativeFieldViewDomainsOf([route(source, target, text)], null, () => null, method)
      .fieldsOf(union)
      ?.get('toLog'),
    undefined
  )
  const indexed: Representation = {
    kind: 'record-with-index',
    shapeId: 'indexed',
    fields: record('indexed', text).fields,
    indexes: [],
    ownership: 'shared-refcount'
  }
  assert.equal(domain.fieldsOf({ kind: 'tagged-union', arms: [convertible, indexed].map(arm) })?.get('toLog'), undefined)
  const stored = nativeFieldViewDomainsOf(
    [route(source, target, text)],
    null,
    () => null,
    classes,
    (shape, key) => (shape === 'public' && key === 'toLog' ? [number] : [])
  )
  assert.equal(stored.fieldsOf(union)?.get('toLog'), undefined, 'an expando a copy stored natively is not absent')
})

test('an ordinary class arm contributes its actual native storage independently of a record view arm', () => {
  const source = record('actual', text)
  const target = record('public', text)
  const declaration = 'NativeClass' as DeclarationId
  const instance: Representation = { kind: 'class-ref', declaration, shapeId: 'NativeClass', ancestors: [], ownership: 'shared-refcount' }
  const layout: ClassLayout = {
    declaration,
    base: null,
    nativeBase: null,
    construct: null,
    instance,
    constructor: null,
    fields: [],
    fieldOwnership: [],
    methods: [],
    accessors: [],
    staticFields: [],
    staticMethods: [],
    staticAccessors: [],
    name: 'NativeClass',
    length: 0,
    nativeStorage: { fields: [{ key: 'shown', value: number, required: true }], omittedOverlays: [] }
  }
  const domain = nativeFieldViewDomainsOf([route(source, target, text)], null, () => null, new Map([[declaration, layout]]))
  const union: Representation = {
    kind: 'tagged-union',
    arms: [target, instance].map((value, ordinal) => ({
      tag: String(ordinal),
      semanticType: String(ordinal) as never,
      runtimeDiscriminator: { kind: 'carrier' },
      value
    }))
  }
  assert.deepEqual(domain.fieldsOf(union)?.get('shown'), [
    { read: text, write: text },
    { read: number, write: number }
  ])
  assert.deepEqual(
    domain.fieldsOf(instance)?.get('shown'),
    [{ read: number, write: number }],
    'projected native class storage remains fixed even when Function provenance is opaque'
  )
  assert.equal(domain.fieldsOf({ ...instance, ownership: 'owned' }), null)
  assert.equal(nativeFieldViewDomainsOf([], null, () => null).fieldsOf(instance), null)
  const { nativeStorage: _storage, ...unprojected } = layout
  assert.equal(nativeFieldViewDomainsOf([], null, () => null, new Map([[declaration, unprojected]])).fieldsOf(instance), null)

  const getter = 'NativeClass.get' as FunctionId
  const absent: Representation = { kind: 'undefined' }
  const publicAbi = { receiver: instance, parameters: [], restFrom: null, result: absent }
  const getterLayout: ClassLayout = {
    ...layout,
    nativeStorage: { fields: [], omittedOverlays: [] },
    accessors: [{ key: 'shown', getter, setter: null, representation: { kind: 'function-value-dispatch', abi: publicAbi } }]
  }
  const bodyAbi = { ...publicAbi, result: { kind: 'void' as const } }
  const absentDomain = nativeFieldViewDomainsOf([], null, (id) => (id === getter ? bodyAbi : null), new Map([[declaration, getterLayout]]))
  assert.deepEqual(
    absentDomain.fieldsOf(instance)?.get('shown'),
    [{ read: absent, write: null }],
    'a void physical getter exposes its published undefined value rather than a void payload token'
  )
  const unsupported: ClassLayout = {
    ...getterLayout,
    accessors: [
      { key: 'shown', getter, setter: null, representation: { kind: 'function-value-dispatch', abi: { ...publicAbi, result: number } } }
    ]
  }
  // An accessor with no admitted route states no route for ITS key; the
  // class's other members keep theirs (a reader of `shown` is then refused).
  assert.equal(
    nativeFieldViewDomainsOf([], null, () => bodyAbi, new Map([[declaration, unsupported]]))
      .fieldsOf(instance)
      ?.has('shown'),
    false
  )
})

test('a live union read retains typed copied expandos on a plain allocation arm', () => {
  const source = record('source', text)
  const viewed = record('viewed', text)
  const copied = { ...record('copied', text), fields: [] }
  const missing = { ...record('missing', text), fields: [] }
  const receiver: Representation = {
    kind: 'tagged-union',
    arms: [viewed, copied, missing].map((value, index) => ({
      tag: String(index),
      semanticType: String(index) as never,
      runtimeDiscriminator: { kind: 'carrier' },
      value
    }))
  }
  const routes = (stored: readonly Representation[]) =>
    nativeFieldViewDomainsOf(
      [route(source, viewed, text)],
      null,
      () => null,
      new Map(),
      (shape, key) => (shape === 'copied' && key === 'shown' ? stored : [])
    )
      .fieldsOf(receiver)
      ?.get('shown')
  const own = { read: text, write: text }
  const absent = { read: { kind: 'undefined' }, write: null, originalAbsent: true }
  const boolean: Representation = { kind: 'scalar', domain: 'boolean' }
  assert.deepEqual(routes([]), [own, absent])
  assert.deepEqual(routes([number]), [own, absent, { read: number, write: null }])
  // An unrelated stored carrier still has to pass the final read conversion.
  assert.deepEqual(routes([number, boolean]), [own, absent, { read: number, write: null }, { read: boolean, write: null }])
})

test('a mixed native view reads an unlisted key from the original Document entry', () => {
  const entry: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const document = { kind: 'dictionary', key: 'string', ownership: 'shared-refcount', value: entry } as const
  const omitted = { ...record('document-view', text), fields: [] }
  const nativeFields: NativeFieldViewPlan = { source: document, target: omitted, fields: [] }
  const documentView: ConversionNode = {
    id: 'document-view',
    source: document,
    target: omitted,
    capability: {
      kind: 'static',
      materializer: {
        id: 'document-view',
        domain: 'document-view',
        allocates: true,
        nativeFieldViewProtocol: 'live',
        documentRecordView: {
          source: document,
          target: omitted,
          step: { kind: 'view', view: { source: document, target: omitted, fields: [], nativeFields, dependencies: [] } },
          nativeFields: [nativeFields],
          dependencies: []
        }
      }
    }
  }
  const named = { ...record('named', text), fields: [...record('named', text).fields, { key: 'toString', value: text, required: true }] }
  const union: Representation = {
    kind: 'tagged-union',
    arms: [named, omitted].map((value, ordinal) => ({
      tag: String(ordinal),
      semanticType: String(ordinal) as never,
      runtimeDiscriminator: { kind: 'carrier' },
      value
    }))
  }
  const reads = nativeFieldViewDomainsOf(
    [documentView],
    null,
    () => null,
    new Map(),
    (shape, key) => (shape === omitted.shapeId && key === 'shown' ? [number, entry] : [])
  )
  const domains = reads.fieldsOf(union)
  assert.deepEqual(domains?.get('shown'), [
    { read: text, write: text },
    { read: { kind: 'undefined' }, write: null, originalAbsent: true },
    { read: number, write: null },
    { read: entry, write: null },
    { read: entry, write: null, declaredAnyEntry: true }
  ])
  assert.equal(domains?.has('toString'), false)

  const array: Representation = { kind: 'array-object', element: entry, ownership: 'shared-refcount', extension: null }
  const arm = (tag: string, value: Representation) => ({
    tag,
    value,
    semanticType: tag as never,
    runtimeDiscriminator: { kind: 'carrier' as const }
  })
  const mixed: Representation = {
    kind: 'tagged-union',
    arms: [arm('undefined', { kind: 'undefined' }), arm('present', { ...union, arms: [...union.arms, arm('array', array)] })]
  }
  assert.equal(reads.fieldsOf(mixed)?.has('shown'), false)
  assert.equal(reads.namedReadWithAbsentArmsOf(mixed, 'shown', new Set()), null)
  assert.equal(reads.namedReadWithAbsentArmsOf(mixed, 'shown', new Set([representationKey(number)])), null)
  assert.deepEqual(reads.namedReadWithAbsentArmsOf(mixed, 'shown', new Set([representationKey(array)])), domains?.get('shown'))
  assert.equal(reads.namedReadWithAbsentArmsOf(mixed, 'toString', new Set([representationKey(array)])), null)

  const withPrimitives = { ...mixed, arms: [...mixed.arms, arm('number', number), arm('string', text)] } as const
  assert.equal(reads.namedReadWithAbsentArmsOf(withPrimitives, 'shown', new Set([representationKey(array)])), null)
  assert.equal(
    reads.namedReadWithAbsentArmsOf(withPrimitives, 'shown', new Set([representationKey(array), representationKey(number)])),
    null
  )
  assert.deepEqual(
    reads.namedReadWithAbsentArmsOf(withPrimitives, 'shown', new Set([array, number, text].map(representationKey))),
    domains?.get('shown')
  )
})

test('a key no live descriptor names reads each original allocation expando, never a guessed slot', () => {
  const source = record('actual', number)
  const target = record('public', text)
  const stored: Representation = { kind: 'scalar', domain: 'boolean' }
  const domain = nativeFieldViewDomainsOf(
    [route(source, target, number)],
    null,
    () => null,
    new Map(),
    (shapeId, key) => (shapeId === 'actual' && key === 'extended' ? [stored] : [])
  )
  assert.deepEqual(domain.absentRoutesOf(target, 'missing'), [{ read: { kind: 'undefined' }, write: null, originalAbsent: true }])
  // A copy that stored a native carrier in the source's expando is a typed route beside the absence.
  assert.deepEqual(domain.absentRoutesOf(target, 'extended'), [
    { read: { kind: 'undefined' }, write: null, originalAbsent: true },
    { read: stored, write: null }
  ])
  // A named key keeps its exact descriptor routes; an uninstalled carrier has no live view to answer for.
  assert.equal(domain.absentRoutesOf(target, 'shown'), null)
  assert.equal(domain.absentRoutesOf(record('uninstalled', text), 'missing'), null)
})

test('a writable class slot needs no expando beside a forwarded record key', () => {
  const target = record('public', number)
  const plain = { ...record('private', number), fields: [] }
  const instance: Representation = {
    kind: 'class-ref',
    declaration: 'owner' as DeclarationId,
    shapeId: 'owner',
    ancestors: [],
    ownership: 'shared-refcount'
  }
  const plans = (write: Representation | null, forward = false): ReadonlyMap<string, readonly NativeFieldViewPlan[]> =>
    new Map([
      [
        target.shapeId,
        [
          { source: plain, target, fields: [{ key: 'shown', read: number, write: null, descriptorForward: true }] },
          { source: instance, target, fields: [{ key: 'shown', read: number, write, ...(forward ? { descriptorForward: true } : {}) }] }
        ]
      ]
    ])
  const open = nativeFieldViewOpenWriteHomesOf(target, plans(number), null, undefined, 'shown')
  assert.deepEqual(open?.homes, [target, plain])
  assert.equal(nativeFieldViewOpenWriteHomesOf(target, plans(number), null), null)
  assert.equal(nativeFieldViewOpenWriteHomesOf(target, plans(number), null, undefined, 'other'), null)
  assert.equal(nativeFieldViewOpenWriteHomesOf(target, plans(null), null, undefined, 'shown'), null)
  assert.equal(nativeFieldViewOpenWriteHomesOf(target, plans(number, true), null, undefined, 'shown'), null)
})

test('an open-key store lands in the plain allocation and each original source behind its views, or is refused', () => {
  const source = record('actual', number)
  const target = record('public', text)
  const plans = nativeFieldViewPlansByTargetOf([route(source, target, number)])
  const open = nativeFieldViewOpenWriteHomesOf(target, plans, null)
  assert.deepEqual(open?.homes, [target, source])
  assert.deepEqual([...(open?.named ?? [])], ['shown'])
  assert.deepEqual(nativeFieldViewOpenWriteHomesOf({ kind: 'optional', payload: target, absence: 'undefined' }, plans, null)?.homes, [
    target,
    source
  ])
  // No installed view, a by-value carrier, or a union is no home this proof covers.
  assert.equal(nativeFieldViewOpenWriteHomesOf(source, plans, null), null)
  assert.equal(nativeFieldViewOpenWriteHomesOf({ ...target, ownership: 'owned' }, plans, null), null)
  const indexed = { ...record('indexed', text), kind: 'record-with-index' as const, indexes: [{ key: 'string' as const, value: text }] }
  const indexedSource = { ...record('indexed-source', number), kind: 'record-with-index' as const, indexes: [] }
  const behindIndexed = nativeFieldViewPlansByTargetOf([route(indexedSource as never, target, number)])
  // A view whose source keeps undeclared keys in an index sidecar has no certified home.
  assert.equal(nativeFieldViewOpenWriteHomesOf(target, behindIndexed, null), null)
  // An indexed receiver is admitted only behind Document views; its own sidecar is no expando home.
  assert.equal(
    nativeFieldViewOpenWriteHomesOf(indexed as never, nativeFieldViewPlansByTargetOf([route(source, indexed as never, number)]), null),
    null
  )
})
