import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, StructuralTypeId } from '../identity/ids.js'
import { createStructuralTypeTable } from '../semantics/model/structural-type-table.js'
import type { StructuralShape } from '../semantics/model/structural-types.js'
import { createRepresentationDeriver } from './derive.js'

const declaration = (name: string): DeclarationId => name as DeclarationId

/** `{ data: any, source: <source> }`: a record with a reference member, so it is never a by-value record. */
const eventBody = (data: StructuralTypeId, source: StructuralTypeId): StructuralShape => ({
  kind: 'object',
  members: [
    { key: { kind: 'string', value: 'data' }, type: data, optional: false, readonly: true, accessor: null },
    { key: { kind: 'string', value: 'source' }, type: source, optional: false, readonly: true, accessor: null }
  ],
  index: [],
  membersDropped: false
})

/** A `{ port: <self> }` port record: an anchor, as a declared interface is. */
const completePort = (table: ReturnType<typeof createStructuralTypeTable>, port: StructuralTypeId): void => {
  const body = table.intern({
    kind: 'object',
    members: [{ key: { kind: 'string', value: 'port' }, type: port, optional: false, readonly: false, accessor: null }],
    index: [],
    membersDropped: false
  })
  table.complete(port, { kind: 'declared', declaration: declaration('MessagePort'), typeArguments: [], body })
}

// lib.dom's `MessageEvent<any>` in a three.js program (an `AudioWorkletNode`
// port's `onmessage`): the walk of a port interface reserved its anchor, and
// while it was open `MessageEvent<any>` finished building with a `source`
// member that read that anchor. The port's walk then unwound and was retried
// under a new anchor, and a second, live `MessageEvent<any>` was built over
// it. The first copy kept its id. The declared-twin lookup (one struct per
// layout for a generic record) answered by table order, so every live
// `MessageEvent<any>` took the dead copy's layout, and the record emitter
// refused its `source` field as "a walk reserved this anchor ... and was
// unwound before completing it".
test('a declared instantiation left behind by an unwound walk is never the layout twin of the live one', () => {
  const table = createStructuralTypeTable()
  const any = table.intern({ kind: 'primitive', primitive: 'any' })

  const deadPort = table.anchor('declared:MessagePort:attempt-1').id
  const deadBody = table.intern(eventBody(any, deadPort))
  const deadEvent = table.intern({ kind: 'declared', declaration: declaration('MessageEvent'), typeArguments: [any], body: deadBody })
  table.abandon(deadPort)

  const livePort = table.anchor('declared:MessagePort:attempt-2').id
  completePort(table, livePort)
  const liveBody = table.intern(eventBody(any, livePort))
  const liveEvent = table.intern({ kind: 'declared', declaration: declaration('MessageEvent'), typeArguments: [any], body: liveBody })

  const sealed = table.seal()
  assert.equal(sealed.get(deadEvent)?.withdrawn, true, 'the copy citing the abandoned anchor is marked withdrawn')
  assert.equal(sealed.get(liveEvent)?.withdrawn, undefined, 'the retried copy is live')

  const carrier = createRepresentationDeriver(sealed).derive(liveEvent)
  assert.equal(carrier.kind, 'native-record-ref')
  assert.equal(carrier.kind === 'native-record-ref' ? carrier.shapeId : null, liveBody)
})
