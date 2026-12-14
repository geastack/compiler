import assert from 'node:assert/strict'
import test from 'node:test'
import { FactState, dependencyComponentSolver, dependencyFactSolver } from './component-solver.js'
import { seededOriginSolver } from './seeded-origins.js'

test('fact cursors keep insertion order across growth and copy-on-write sharing', () => {
  class State extends FactState<string, number, never> {
    constructor(readonly solverKey: string) {
      super()
    }
  }
  const left = new State('left')
  const right = new State('right')
  for (let value = 1; value <= 9; value++) {
    left.add(value)
    right.add(value)
  }
  assert.deepEqual([...left.factsFrom(7)], [8, 9])
  assert.equal(left.shareFactsOf(right), true)
  assert.deepEqual([...right.factsFrom(7)], [8, 9])
  const backingSize = () => {
    const seen = new WeakSet<object>()
    const totals = { facts: 0, order: 0 }
    for (const state of [left, right]) state.countBackingFacts(seen, totals)
    return totals
  }
  assert.deepEqual([...left.factsFrom(7)], [8, 9])
  assert.deepEqual(backingSize(), { facts: 9, order: 9 })
  left.add(8)
  left.add(10)
  right.add(-0)
  right.add(0)
  right.add(11)
  assert.deepEqual(backingSize(), { facts: 21, order: 11 })
  assert.deepEqual([...left.factsFrom(8)], [9, 10])
  assert.deepEqual([...right.factsFrom(8)], [9, 0, 11])
  assert.deepEqual(backingSize(), { facts: 21, order: 21 })
  assert.deepEqual([...left.factsFrom(left.size)], [])
  const copied = new Set([0])
  right.appendFactsTo(copied, 8)
  left.appendFactsTo(copied, 8)
  assert.deepEqual([...copied], [0, 9, 11, 10])
})

test('fact cursors survive tail rollover and keep their backing after copy-on-write', () => {
  class State extends FactState<string, number, never> {
    constructor(readonly solverKey: string) {
      super()
    }
  }
  const left = new State('left')
  const { seed } = dependencyFactSolver<State, number, never>(
    { transfer: () => new Set(), seal: () => ({ locallyComplete: true }) },
    'all-dependencies',
    true
  )
  seed(left)
  for (let value = 1; value <= 505; value++) left.add(value)
  const growing = left.factsFrom(503)
  assert.equal(growing.next().value, 504)
  for (let value = 506; value <= 600; value++) left.add(value)
  assert.deepEqual(
    [...growing],
    Array.from({ length: 96 }, (_, index) => 505 + index)
  )
  const cursor = left.factsFrom(598)
  assert.equal(cursor.next().value, 599)
  for (let value = 601; value <= 900; value++) left.add(value)
  assert.deepEqual(
    [...cursor],
    Array.from({ length: 301 }, (_, index) => 600 + index)
  )
  assert.deepEqual([...left.factsFrom(897)], [898, 899, 900])

  const right = new State('right')
  seed(right)
  for (const value of left) right.add(value)
  assert.equal(right.shareFactsOf(left), true)
  const saved = right.factsFrom(898)
  assert.equal(saved.next().value, 899)
  right.add(-0)
  right.add(0)
  right.add(NaN)
  right.add(NaN)
  left.add(901)
  assert.deepEqual([...saved], [900, 901])
  assert.deepEqual([...right.factsFrom(898)], [899, 900, 0, NaN])

  const copied = new Set([900])
  right.appendFactsTo(copied, 600)
  assert.deepEqual([...copied], [900, ...Array.from({ length: 299 }, (_, index) => 601 + index), 0, NaN])
  const totals = { facts: 0, order: 0, denseBytes: 0, denseEntries: 0 }
  const seen = new WeakSet<object>()
  left.countBackingFacts(seen, totals)
  right.countBackingFacts(seen, totals)
  assert.equal(totals.facts, 1803)
  const tail = process.env.GEA_SOLVER_FACT_ORDER_TAIL === '1'
  const dense = !tail && process.env.GEA_SOLVER_FACT_ORDER_DENSE === '1'
  assert.equal(totals.order, tail ? 512 : 1803)
  assert.equal(totals.denseEntries, dense ? 1803 : 0)
  assert.equal(totals.denseBytes, dense ? 8192 : 0)
})

test('switching backing sets preserves all remaining owners and their fact order', () => {
  class State extends FactState<string, number, never> {
    constructor(readonly solverKey: string) {
      super()
    }
  }
  const first = new State('first')
  const second = new State('second')
  const relay = new State('relay')
  const other = new State('other')
  const original = Array.from({ length: 10 }, (_, index) => index)
  for (const value of original) for (const state of [first, second, relay, other]) state.add(value)
  assert.equal(first.shareFactsOf(second), true)
  assert.equal(relay.shareFactsOf(second), true)
  assert.equal(relay.shareFactsOf(other), true)
  first.add(10)
  second.add(11)
  relay.add(12)
  other.add(13)
  assert.deepEqual([...first], [...original, 10])
  assert.deepEqual([...second], [...original, 11])
  assert.deepEqual([...relay], [...original, 12])
  assert.deepEqual([...other], [...original, 13])
})

test('all-dependencies admits complete self and mutual recursion and expands each node once', () => {
  const graph = new Map<string, { locallyComplete: boolean; dependencies: readonly string[] }>([
    ['self', { locallyComplete: true, dependencies: ['self'] }],
    ['left', { locallyComplete: true, dependencies: ['right'] }],
    ['right', { locallyComplete: true, dependencies: ['left'] }]
  ])
  const expansions = new Map<string, number>()
  const solve = dependencyComponentSolver((key: string) => {
    expansions.set(key, (expansions.get(key) ?? 0) + 1)
    return graph.get(key)!
  }, 'all-dependencies')

  assert.equal(solve('left').status, 'complete')
  assert.equal(solve('right').status, 'complete')
  assert.equal(solve('self').status, 'complete')
  assert.deepEqual(
    [...expansions],
    [
      ['left', 1],
      ['right', 1],
      ['self', 1]
    ]
  )
})

test('a recursive dependency stays refused when one local frame is opaque', () => {
  const solve = dependencyComponentSolver(
    (key: string) =>
      key === 'left'
        ? { locallyComplete: true, dependencies: ['right'] }
        : { locallyComplete: false, dependencies: ['left'], causes: ['unknown-target'] },
    'all-dependencies'
  )
  assert.equal(solve('left').status, 'refused')
  assert.deepEqual(solve('left').explain(), [{ kind: 'opaque', root: 'right', cause: 'unknown-target', path: ['left', 'right'] }])
})

test('opaque terminal causes propagate through every dependency path lazily', () => {
  let causeReads = 0
  const opaque = (cause: string) =>
    Object.defineProperty({ locallyComplete: false, dependencies: [] as readonly string[] }, 'causes', {
      get: () => {
        causeReads += 1
        return [cause]
      }
    })
  const graph = new Map<string, { locallyComplete: boolean; dependencies: readonly string[]; causes?: readonly string[] }>([
    ['root', { locallyComplete: true, dependencies: ['left', 'right'] }],
    ['left', { locallyComplete: true, dependencies: ['opaque-a'] }],
    ['right', { locallyComplete: true, dependencies: ['opaque-b'] }],
    ['opaque-a', opaque('external-target')],
    ['opaque-b', opaque('spread-frame')]
  ])
  const solve = dependencyComponentSolver((key: string) => graph.get(key)!, 'all-dependencies')
  const result = solve('root')
  assert.equal(result.status, 'refused')
  assert.equal(causeReads, 0)
  assert.deepEqual(result.explain(1), [{ kind: 'opaque', root: 'opaque-a', cause: 'external-target', path: ['root', 'left', 'opaque-a'] }])
  assert.equal(causeReads, 1)
  const reasons = result.explain()
  assert.equal(causeReads, 3)
  assert.deepEqual(
    reasons.map((reason) => {
      assert.equal(reason.kind, 'opaque')
      if (reason.kind !== 'opaque') throw new Error('expected an opaque terminal cause')
      const { kind, root, cause, path } = reason
      return { kind, root, cause, path }
    }),
    [
      { kind: 'opaque', root: 'opaque-a', cause: 'external-target', path: ['root', 'left', 'opaque-a'] },
      { kind: 'opaque', root: 'opaque-b', cause: 'spread-frame', path: ['root', 'right', 'opaque-b'] }
    ]
  )
})

test('an incomplete node without an authored cause remains an explicit root', () => {
  const solve = dependencyComponentSolver(
    (key: string) => (key === 'root' ? { locallyComplete: true, dependencies: ['unknown'] } : { locallyComplete: false, dependencies: [] }),
    'all-dependencies'
  )
  assert.deepEqual(solve('root').explain(), [{ kind: 'incomplete-node', root: 'unknown', path: ['root', 'unknown'] }])
})

test('seeded-origin wrapper retains seeded, vacuous and unseeded-cycle behavior', () => {
  const graph = new Map<string, { seed: boolean; admitted: boolean; dependencies: readonly string[] }>([
    ['seeded-a', { seed: false, admitted: true, dependencies: ['seeded-b'] }],
    ['seeded-b', { seed: true, admitted: true, dependencies: ['seeded-a'] }],
    ['empty', { seed: false, admitted: true, dependencies: [] }],
    ['cycle-a', { seed: false, admitted: true, dependencies: ['cycle-b'] }],
    ['cycle-b', { seed: false, admitted: true, dependencies: ['cycle-a'] }],
    ['sibling', { seed: true, admitted: true, dependencies: [] }],
    ['grounded-a', { seed: false, admitted: true, dependencies: ['grounded-b', 'sibling'] }],
    ['grounded-b', { seed: false, admitted: true, dependencies: ['grounded-a'] }],
    ['mixed', { seed: false, admitted: true, dependencies: ['cycle-a', 'sibling'] }],
    ['opaque', { seed: false, admitted: false, dependencies: [] }]
  ])
  const origins = seededOriginSolver((key: string) => graph.get(key)!)
  assert.equal(origins('seeded-a'), 'allocated')
  assert.equal(origins('seeded-b'), 'allocated')
  assert.equal(origins('empty'), 'vacuous')
  assert.equal(origins('cycle-a'), 'refused')
  assert.equal(origins('cycle-b'), 'refused')
  assert.equal(origins('grounded-a'), 'allocated', 'a proven dependency allocation grounds the whole cycle')
  assert.equal(origins('grounded-b'), 'allocated')
  assert.equal(origins('mixed'), 'refused', 'a separate allocation cannot seed an ungrounded dependency cycle')
  assert.equal(origins('opaque'), 'refused')
})

test('seeded-origin grounding can come from a completed dependency component', () => {
  const origins = seededOriginSolver((key: string) =>
    key === 'root' ? { seed: false, admitted: true, dependencies: ['leaf'] } : { seed: true, admitted: true, dependencies: [] }
  )
  assert.equal(origins('root'), 'allocated')
})

test('admission stops at a refused origin and leaves siblings available to other roots', () => {
  const expanded: string[] = []
  const origins = seededOriginSolver((key: string) => {
    expanded.push(key)
    if (key === 'root') return { seed: false, admitted: true, dependencies: ['cycle', 'opaque', 'sibling'] }
    if (key === 'cycle') return { seed: true, admitted: true, dependencies: ['root'] }
    return { seed: key === 'sibling', admitted: key !== 'opaque', dependencies: [] }
  }, true)
  assert.equal(origins('root'), 'refused')
  assert.deepEqual(expanded, ['root', 'cycle', 'opaque'])
  assert.equal(origins('sibling'), 'allocated')
  assert.equal(origins('cycle'), 'refused')
})

test('seeded-origin explanation names an ungrounded recursive component', () => {
  const solve = dependencyComponentSolver(
    (key: string) => ({ locallyComplete: true, dependencies: [key === 'left' ? 'right' : 'left'] }),
    'seeded-origin'
  )
  const result = solve('left')
  assert.equal(result.status, 'refused')
  assert.deepEqual(result.explain(), [{ kind: 'unseeded-cycle', members: ['right', 'left'], path: ['left'] }])
})

test('fact propagation discovers every receiver target and is independent of query order', () => {
  const makeSolver = () =>
    dependencyFactSolver<string, string, string>((key) => {
      if (key === 'origins')
        return {
          transfer: () => new Set(['ClassA', 'ClassB']),
          seal: () => ({ locallyComplete: true, seed: true })
        }
      if (key === 'invoke')
        return {
          transfer: (read) => {
            const facts = new Set<string>()
            for (const receiver of read('origins')) for (const target of read(`${receiver}.method`)) facts.add(target)
            return facts
          },
          seal: (read) => {
            read('origins')
            return { locallyComplete: true }
          }
        }
      if (key === 'ClassA.method' || key === 'ClassB.method')
        return {
          transfer: () => new Set([key.replace('.method', '.run')]),
          seal: () => ({ locallyComplete: true })
        }
      throw new Error(`unexpected node: ${key}`)
    }, 'all-dependencies').solve

  const forward = makeSolver()
  const forwardResult = forward('invoke')
  assert.equal(forwardResult.status, 'complete')
  if (forwardResult.status !== 'complete') throw new Error('expected a complete invocation')
  assert.deepEqual([...forwardResult.facts].sort(), ['ClassA.run', 'ClassB.run'])
  assert.equal(forward('origins').status, 'complete')

  const reversed = makeSolver()
  assert.equal(reversed('origins').status, 'complete')
  const reversedResult = reversed('invoke')
  assert.equal(reversedResult.status, 'complete')
  if (reversedResult.status !== 'complete') throw new Error('expected a complete invocation')
  assert.deepEqual([...reversedResult.facts].sort(), [...forwardResult.facts].sort())
})

test('an unseeded recursive origin branch cannot borrow a sibling allocation', () => {
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'mixed')
      return {
        transfer: (read) => new Set([...read('cycle'), ...read('allocation')]),
        seal: (read) => {
          read('cycle')
          read('allocation')
          return { locallyComplete: true }
        }
      }
    if (key === 'cycle')
      return {
        transfer: (read) => new Set(read('cycle')),
        seal: (read) => {
          read('cycle')
          return { locallyComplete: true }
        }
      }
    if (key === 'allocation')
      return {
        transfer: () => new Set(['Item']),
        seal: () => ({ locallyComplete: true, seed: true })
      }
    throw new Error(`unexpected node: ${key}`)
  }, 'seeded-origin')

  const result = solve('mixed')
  assert.equal(result.status, 'refused')
  assert.equal('facts' in result, false, 'partial values from the allocation sibling are not public')
  assert.deepEqual(result.explain(), [{ kind: 'unseeded-cycle', members: ['cycle'], path: ['mixed', 'cycle'] }])
})

test('facts propagate beside an opaque sibling, while closure refuses the partial result', () => {
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'root')
      return {
        transfer: (read) => new Set([...read('known'), ...read('opaque')]),
        seal: (read) => {
          read('known')
          read('opaque')
          return { locallyComplete: true }
        }
      }
    if (key === 'known')
      return {
        transfer: () => new Set(['known-target']),
        seal: () => ({ locallyComplete: true })
      }
    if (key === 'opaque')
      return {
        transfer: () => new Set<string>(),
        seal: () => ({ locallyComplete: false, causes: ['unknown-target'] })
      }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const result = solve('root')
  assert.equal(result.status, 'refused')
  assert.equal('facts' in result, false, 'partially propagated target sets remain internal')
  assert.equal(
    result.hasOpaqueCause((cause) => cause === 'unknown-target'),
    true
  )
  assert.equal(
    result.hasOpaqueCause((cause) => cause === 'elsewhere'),
    false
  )
  assert.deepEqual(result.explain(), [{ kind: 'opaque', root: 'opaque', cause: 'unknown-target', path: ['root', 'opaque'] }])
})

test('grounding domains do not let a sibling allocation or function identity ground an empty origin cycle', () => {
  const allocation = 'allocation-origin'
  const functionIdentity = 'function-identity'
  const solve = dependencyComponentSolver<string, string>((key) => {
    if (key === 'root')
      return {
        locallyComplete: true,
        dependencies: ['origin-a', 'sibling-allocation'],
        groundingDependencies: [{ domain: allocation, dependency: 'sibling-allocation' }]
      }
    if (key === 'origin-a')
      return {
        locallyComplete: true,
        dependencies: ['origin-b', 'known-function-target', 'obligation-only-allocation'],
        groundingRequirements: [allocation],
        groundingDependencies: [{ domain: functionIdentity, dependency: 'known-function-target' }]
      }
    if (key === 'origin-b')
      return {
        locallyComplete: true,
        dependencies: ['origin-a'],
        groundingRequirements: [allocation]
      }
    if (key === 'known-function-target')
      return {
        locallyComplete: true,
        dependencies: ['cross-domain-allocation'],
        groundingSeeds: [functionIdentity],
        groundingDependencies: [{ domain: allocation, dependency: 'cross-domain-allocation' }]
      }
    if (key === 'cross-domain-allocation') return { locallyComplete: true, dependencies: [], groundingSeeds: [allocation] }
    if (key === 'obligation-only-allocation')
      return {
        locallyComplete: true,
        dependencies: ['origin-a'],
        groundingSeeds: [allocation]
      }
    if (key === 'sibling-allocation') return { locallyComplete: true, dependencies: [], groundingSeeds: [allocation] }
    throw new Error(`unexpected node: ${key}`)
  }, 'grounding-domains')

  const result = solve('root')
  assert.equal(result.status, 'refused')
  assert.equal(result.groundedDomains.has(allocation), true, 'the acyclic root can see its sibling origin')
  const cycle = result.explain()[0]
  assert.equal(cycle?.kind, 'unseeded-cycle')
  if (cycle?.kind !== 'unseeded-cycle' || !('domain' in cycle)) throw new Error('expected a domain-specific cycle cause')
  assert.equal(cycle.domain, allocation)
  assert.deepEqual(new Set(cycle.members), new Set(['origin-a', 'origin-b', 'obligation-only-allocation']))
  assert.deepEqual(cycle.path, ['root', 'origin-a'])
})

test('a verified allocation grounds a mixed origin and invocation component through its labelled origin edge', () => {
  const allocation = 'allocation-origin'
  const solve = dependencyComponentSolver<string, string>((key) => {
    if (key === 'origin')
      return {
        locallyComplete: true,
        dependencies: ['invocation-target', 'allocation'],
        groundingRequirements: [allocation],
        groundingDependencies: [{ domain: allocation, dependency: 'allocation' }]
      }
    if (key === 'invocation-target') return { locallyComplete: true, dependencies: ['origin'] }
    if (key === 'allocation') return { locallyComplete: true, dependencies: [], groundingSeeds: [allocation] }
    throw new Error(`unexpected node: ${key}`)
  }, 'grounding-domains')

  const result = solve('origin')
  assert.equal(result.status, 'complete')
  assert.equal(result.groundedDomains.has(allocation), true)
  assert.deepEqual(result.explain(), [])
})

test('recursive invocation components need complete targets, not allocation seeds', () => {
  const solve = dependencyComponentSolver<string, string>(
    (key) =>
      key === 'left-call'
        ? { locallyComplete: true, dependencies: ['right-call'] }
        : { locallyComplete: true, dependencies: ['left-call'] },
    'grounding-domains'
  )
  const result = solve('left-call')
  assert.equal(result.status, 'complete')
  assert.equal(result.grounded, false)
  assert.equal(result.groundedDomains.size, 0)
})

test('observed candidates are discovered without becoming closure requirements', () => {
  let candidateExpanded = false
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'query')
      return {
        transfer: (_read, observe) => {
          observe('candidate')
          return new Set<string>()
        },
        seal: (read, observe) => {
          observe('candidate')
          read('certified-closure')
          return { locallyComplete: true }
        }
      }
    if (key === 'candidate') {
      candidateExpanded = true
      return { transfer: () => new Set<string>(), seal: () => ({ locallyComplete: false, causes: ['unrelated-opaque-candidate'] }) }
    }
    if (key === 'certified-closure') return { transfer: () => new Set<string>(), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const result = solve('query')
  assert.equal(candidateExpanded, true, 'observation still discovers and expands the candidate')
  assert.equal(result.status, 'complete', 'the separately required closure alone controls completeness')
  assert.deepEqual(result.explain(), [], 'an observed-only opaque node is outside the closure explanation')
})

test('upgrading an observation to a required read refuses with the dependency path', () => {
  const changed: string[] = []
  const { solve } = dependencyFactSolver<string, string, string>(
    (key) => {
      if (key === 'query')
        return {
          transfer: (_read, observe) => {
            observe('opaque-candidate')
            return new Set<string>()
          },
          seal: (read, observe) => {
            observe('opaque-candidate')
            read('opaque-candidate')
            return { locallyComplete: true }
          }
        }
      if (key === 'opaque-candidate')
        return { transfer: () => new Set<string>(), seal: () => ({ locallyComplete: false, causes: ['unknown-callers'] }) }
      throw new Error(`unexpected node: ${key}`)
    },
    'all-dependencies',
    false,
    undefined,
    (key) => changed.push(key)
  )

  const result = solve('query')
  assert.deepEqual(changed, ['query'])
  assert.equal(result.status, 'refused')
  assert.deepEqual(result.explain(), [
    { kind: 'opaque', root: 'opaque-candidate', cause: 'unknown-callers', path: ['query', 'opaque-candidate'] }
  ])
})

test('observed fact growth revisits its dependent transfer', () => {
  let queryTransfers = 0
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'query')
      return {
        transfer: (_read, observe) => {
          queryTransfers++
          return new Set(observe('candidate'))
        },
        seal: (_read, observe) => {
          observe('candidate')
          return { locallyComplete: true }
        }
      }
    if (key === 'candidate')
      return {
        transfer: (read) => new Set(read('leaf')),
        seal: (read) => {
          read('leaf')
          return { locallyComplete: true }
        }
      }
    if (key === 'leaf') return { transfer: () => new Set(['discovered-target']), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const result = solve('query')
  assert.equal(result.status, 'complete')
  if (result.status !== 'complete') throw new Error('expected observed facts to settle')
  assert.ok(queryTransfers > 1, 'the query transfer reruns after the observed candidate grows')
  assert.deepEqual([...result.facts], ['discovered-target'])
})

test('observations preserve query-order-independent discovery and closure', () => {
  const makeSolver = () =>
    dependencyFactSolver<string, string, string>((key) => {
      if (key === 'query')
        return {
          transfer: (read, observe) => new Set([...observe('candidate'), ...read('closure')]),
          seal: (read, observe) => {
            observe('candidate')
            read('closure')
            return { locallyComplete: true }
          }
        }
      if (key === 'candidate') return { transfer: () => new Set(['candidate-target']), seal: () => ({ locallyComplete: true }) }
      if (key === 'closure') return { transfer: () => new Set(['certified-target']), seal: () => ({ locallyComplete: true }) }
      if (key === 'other-root')
        return {
          transfer: (read) => new Set(read('query')),
          seal: (read) => {
            read('query')
            return { locallyComplete: true }
          }
        }
      throw new Error(`unexpected node: ${key}`)
    }, 'all-dependencies').solve

  const forward = makeSolver()
  const forwardQuery = forward('query')
  const forwardOther = forward('other-root')
  const reverse = makeSolver()
  const reverseOther = reverse('other-root')
  const reverseQuery = reverse('query')
  assert.equal(forwardQuery.status, 'complete')
  assert.equal(reverseQuery.status, 'complete')
  assert.equal(forwardOther.status, 'complete')
  assert.equal(reverseOther.status, 'complete')
  if (forwardQuery.status !== 'complete' || reverseQuery.status !== 'complete') throw new Error('expected complete query roots')
  if (forwardOther.status !== 'complete' || reverseOther.status !== 'complete') throw new Error('expected complete dependent roots')
  assert.deepEqual([...forwardQuery.facts].sort(), ['candidate-target', 'certified-target'])
  assert.deepEqual([...reverseQuery.facts].sort(), [...forwardQuery.facts].sort())
  assert.deepEqual([...forwardOther.facts].sort(), [...forwardQuery.facts].sort())
  assert.deepEqual([...reverseOther.facts].sort(), [...forwardQuery.facts].sort())
  assert.deepEqual(forwardQuery.explain(), reverseQuery.explain())
})

test('an observed edge cannot carry a required grounding witness', () => {
  const origin = 'allocation-origin'
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'origin')
      return {
        transfer: (_read, observe) => {
          observe('allocation')
          return new Set<string>()
        },
        seal: (_read, observe) => {
          observe('allocation')
          return {
            locallyComplete: true,
            groundingRequirements: [origin],
            groundingDependencies: [{ domain: origin, dependency: 'allocation' }]
          }
        }
      }
    if (key === 'allocation')
      return { transfer: () => new Set(['Item']), seal: () => ({ locallyComplete: true, groundingSeeds: [origin] }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'grounding-domains')

  assert.throws(() => solve('origin'), /grounding dependency must also be a closure dependency/)
})

test('grounded facts are query-order independent and opaque siblings still refuse', () => {
  const makeSolver = () =>
    dependencyFactSolver<string, string, string>((key) => {
      if (key === 'entry')
        return {
          transfer: (read) => new Set([...read('origin'), ...read('opaque')]),
          seal: (read) => {
            read('origin')
            read('opaque')
            return { locallyComplete: true }
          }
        }
      if (key === 'origin')
        return {
          transfer: (read) => new Set([...read('call-fact'), ...read('allocation')]),
          seal: (read) => {
            read('call-fact')
            read('allocation')
            return {
              locallyComplete: true,
              groundingRequirements: ['allocation-origin'],
              groundingDependencies: [{ domain: 'allocation-origin', dependency: 'allocation' }]
            }
          }
        }
      if (key === 'call-fact')
        return {
          transfer: (read) => new Set(read('origin')),
          seal: (read) => {
            read('origin')
            return { locallyComplete: true }
          }
        }
      if (key === 'allocation')
        return {
          transfer: () => new Set(['Item']),
          seal: () => ({ locallyComplete: true, groundingSeeds: ['allocation-origin'] })
        }
      if (key === 'opaque')
        return {
          transfer: () => new Set<string>(),
          seal: () => ({ locallyComplete: false, causes: ['external-caller'] })
        }
      throw new Error(`unexpected node: ${key}`)
    }, 'grounding-domains').solve

  const first = makeSolver()
  const firstOrigin = first('origin')
  assert.equal(firstOrigin.status, 'complete')
  const firstEntry = first('entry')
  assert.equal(firstEntry.status, 'refused')

  const reversed = makeSolver()
  const reversedEntry = reversed('entry')
  assert.equal(reversedEntry.status, 'refused')
  const reversedOrigin = reversed('origin')
  assert.equal(reversedOrigin.status, 'complete')
  if (firstOrigin.status !== 'complete' || reversedOrigin.status !== 'complete') throw new Error('expected complete origin facts')
  assert.deepEqual([...reversedOrigin.facts], [...firstOrigin.facts])
  assert.deepEqual(firstEntry.explain(), reversedEntry.explain())
  assert.deepEqual(firstEntry.explain(), [{ kind: 'opaque', root: 'opaque', cause: 'external-caller', path: ['entry', 'opaque'] }])
})

// `holdersOf` inverts `read`/`observe`: instead of a node naming the
// dependencies it might hold a fact from, it asks the solver which nodes
// already hold a given fact VALUE. This is what `unknown-reads` in
// `source-value-session.ts` uses to stop 570 containers each `observe`-ing
// the same 968 computed-key receivers -- see the type's own doc comment in
// component-solver.ts for the full shape.

test('holdersOf finds a holder that appears only after the subscriber already ran', () => {
  const { solve, seed } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'subscriber')
      return {
        transfer: (_read, _observe, holdersOf) => new Set(holdersOf('container')),
        seal: () => ({ locallyComplete: true })
      }
    if (key === 'late-candidate') return { transfer: () => new Set(['container']), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const before = solve('subscriber')
  assert.equal(before.status, 'complete')
  if (before.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual([...before.facts], [], 'no candidate has published the fact yet')

  // Nothing in the graph reads or observes `late-candidate` -- a reverse
  // index only finds nodes that already exist, so the caller must
  // materialise it explicitly, exactly as `source-value-session.ts` seeds
  // every unknown-read receiver once for the session.
  seed('late-candidate')
  const after = solve('subscriber')
  assert.equal(after.status, 'complete')
  if (after.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual(
    [...after.facts],
    ['late-candidate'],
    'the value-subscription registered by the first call wakes the subscriber once the fact is published, with no edge named up front'
  )
})

test('holdersOf finds every state that publishes the same fact', () => {
  const { solve, seed } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'subscriber')
      return {
        transfer: (_read, _observe, holdersOf) => new Set(holdersOf('shared-fact')),
        seal: () => ({ locallyComplete: true })
      }
    if (key === 'candidate-a' || key === 'candidate-b')
      return { transfer: () => new Set(['shared-fact']), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  seed('candidate-a')
  seed('candidate-b')
  const result = solve('subscriber')
  assert.equal(result.status, 'complete')
  if (result.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual([...result.facts].sort(), ['candidate-a', 'candidate-b'])
})

test('holdersOf answers over seeded candidates only, including facts published before seeding', () => {
  const { solve, seed } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'subscriber')
      return {
        transfer: (read, _observe, holdersOf) => {
          read('bystander')
          return new Set(holdersOf('shared-fact'))
        },
        seal: () => ({ locallyComplete: true })
      }
    if (key === 'bystander' || key === 'candidate')
      return { transfer: () => new Set(['shared-fact']), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const before = solve('subscriber')
  if (before.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual([...before.facts], [], 'a state that merely holds the value is not a candidate')

  solve('candidate')
  seed('candidate')
  const after = solve('subscriber')
  if (after.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual([...after.facts], ['candidate'], 'seeding a state that already published wakes the subscriber')
})

test('a later seal change evicts every cached answer that reaches it, and only those', () => {
  const { solve, seed } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'outer') return { transfer: (read) => new Set(read('inner')), seal: () => ({ locallyComplete: true }) }
    if (key === 'inner')
      return {
        transfer: () => new Set(['inner-fact']),
        seal: (_read, _observe, holdersOf) => {
          const opaque = [...holdersOf('poison')].length > 0
          return opaque ? { locallyComplete: false, causes: ['poisoned'] } : { locallyComplete: true }
        }
      }
    if (key === 'unrelated' || key === 'poisoner')
      return { transfer: () => new Set(key === 'poisoner' ? ['poison'] : ['ok']), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  assert.equal(solve('outer').status, 'complete')
  assert.equal(solve('unrelated').status, 'complete')
  seed('poisoner')
  assert.equal(solve('poisoner').status, 'complete')
  assert.equal(solve('inner').status, 'refused', 'the re-sealed node itself is re-answered')
  assert.equal(solve('outer').status, 'refused', 'a cached answer reaching it over a required edge is evicted')
  assert.equal(solve('unrelated').status, 'complete')
})

test('holdersOf returns nothing for a fact nobody has ever published', () => {
  const { solve } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'subscriber')
      return {
        transfer: (_read, _observe, holdersOf) => new Set(holdersOf('never-published')),
        seal: () => ({ locallyComplete: true })
      }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  const result = solve('subscriber')
  assert.equal(result.status, 'complete')
  if (result.status !== 'complete') throw new Error('expected a complete subscriber')
  assert.deepEqual([...result.facts], [], 'an empty holder set is a valid answer, not a refusal')
})

test('a seeded node with no subscriber still transfers and publishes its facts', () => {
  let transferred = false
  const { solve, seed } = dependencyFactSolver<string, string, string>((key) => {
    if (key === 'lonely-candidate')
      return {
        transfer: () => {
          transferred = true
          return new Set(['candidate-fact'])
        },
        seal: () => ({ locallyComplete: true })
      }
    if (key === 'unrelated-root') return { transfer: () => new Set<string>(), seal: () => ({ locallyComplete: true }) }
    throw new Error(`unexpected node: ${key}`)
  }, 'all-dependencies')

  seed('lonely-candidate')
  assert.equal(transferred, false, 'seed only schedules the node -- nothing has drained the queue yet')
  const result = solve('unrelated-root')
  assert.equal(result.status, 'complete')
  assert.equal(
    transferred,
    true,
    'a root query drains the whole shared queue, including a seeded node nobody reads, observes, or asks holdersOf about'
  )
})

test('admission settles an exact holder scope without draining unrelated publishers', () => {
  const candidates = new Map([
    ['direct', true],
    ['relay', true],
    ['later-seeded', true]
  ])
  const scope = { observation: 'publisher-scope', candidates }
  const facts = new Set(['held'])
  let unrelatedTransfers = 0
  const solver = dependencyFactSolver<string, string, string>(
    (key) => ({
      transfer: (_read, observe, holdersOf) => {
        switch (key) {
          case 'scoped-reader':
            return new Set(holdersOf('held', scope))
          case 'global-reader':
            return new Set(holdersOf('held'))
          case 'publisher-scope':
            for (const candidate of candidates.keys()) observe(candidate)
            return new Set()
          case 'relay':
            return new Set(observe('seed'))
          case 'unrelated':
            unrelatedTransfers++
            return facts
          default:
            return facts
        }
      },
      seal: () => ({ locallyComplete: true })
    }),
    'all-dependencies'
  )
  solver.seed('unrelated')
  solver.seed('relay')
  solver.seed('direct')
  const scoped = solver.solveForAdmission('scoped-reader')
  assert.ok(scoped?.status === 'complete')
  assert.deepEqual([...scoped.facts], ['direct', 'relay'])
  assert.equal(unrelatedTransfers, 0)
  const global = solver.solveForAdmission('global-reader')
  assert.ok(global?.status === 'complete')
  assert.deepEqual([...global.facts], ['direct', 'relay', 'unrelated'])
  assert.equal(unrelatedTransfers, 1)
  const repeated = solver.solveForAdmission('scoped-reader')
  assert.ok(repeated?.status === 'complete')
  assert.deepEqual([...repeated.facts], ['direct', 'relay'])
  solver.seed('later-seeded')
  const afterSeed = solver.solveForAdmission('scoped-reader')
  assert.ok(afterSeed?.status === 'complete')
  assert.deepEqual([...afterSeed.facts], ['direct', 'relay', 'later-seeded'])
})

test('a discovery-only holder scope reopens for a dirty publisher without repeating discovery', () => {
  const publishers = { observation: 'publishers', candidates: new Map([['publisher', true]]) }
  const triggers = { observation: 'triggers', candidates: new Map([['trigger', true]]) }
  let publisherScopeTransfers = 0
  let publisherScopeSeals = 0
  const solver = dependencyFactSolver<string, string, string>(
    {
      discoversOnly: (key) => key === 'publishers' || key === 'triggers',
      transfer(_read, observe, holders, key) {
        switch (key) {
          case 'reader':
            return new Set(holders('ready', publishers))
          case 'publishers':
            publisherScopeTransfers++
            observe('publisher')
            break
          case 'publisher':
            return new Set([...holders('triggered', triggers)].length === 0 ? [] : ['ready'])
          case 'triggers':
            observe('trigger')
            break
          case 'trigger':
            return new Set(['triggered'])
        }
        return new Set()
      },
      seal(_read, _observe, _holders, key) {
        if (key === 'publishers') publisherScopeSeals++
        return { locallyComplete: true }
      }
    },
    'all-dependencies'
  )
  solver.seed('publisher')
  const initial = solver.solveForAdmission('reader')
  assert.ok(initial?.status === 'complete')
  assert.deepEqual([...initial.facts], [])
  // Index a fact from an already observed state. Its publication dirties
  // the candidate, but the outer reader has not seen its new fact yet.
  solver.seed('trigger')
  const later = solver.solveForAdmission('reader')
  assert.ok(later?.status === 'complete')
  assert.deepEqual([...later.facts], ['publisher'])
  assert.equal(publisherScopeTransfers, 1)
  assert.equal(publisherScopeSeals, 1)
})

test('mixed union, membership, and partition readers avoid broad duplicate wakes', () => {
  const noise = Array.from({ length: 16 }, (_, index) => `noise-${index}`)
  const issued = [...noise, 'wanted', 'partitioned', 'novel', 'upgrade', 'after-upgrade', 'refuse']
  const scope = { observation: 'scope', candidates: new Map(issued.map((name) => [name, true])) }
  const flag = 'GEA_SOLVER_MIXED_SELECTIVE_READS'
  const previous = process.env[flag]
  const run = (mixed: boolean) => {
    process.env[flag] = mixed ? '1' : '0'
    const solver = dependencyFactSolver<string, string, string>(
      {
        factPartition: (_, fact) => (fact === 'partitioned' ? 'watched' : 'other'),
        transfer(read, observe, holders, key, refuse, observeHas, readUnion) {
          if (key === 'scope') {
            for (const candidate of issued) observe(candidate)
            return new Set()
          }
          if (key === 'source') {
            const facts = new Set(holders('published', scope))
            if (facts.has('refuse')) refuse()
            return facts
          }
          if (key === 'reader') {
            const facts = new Set([...noise, 'wanted', 'partitioned', 'after-upgrade', ...readUnion('source')])
            if (observeHas('source', 'wanted')) facts.add('membership-hit')
            if (observe('source', 'watched').has('partitioned')) facts.add('partition-hit')
            if ([...holders('full-read', scope)].length && read('source').has('after-upgrade')) facts.add('broad-hit')
            return facts
          }
          return new Set([key === 'upgrade' ? 'full-read' : 'published'])
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies'
    )
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    for (const fact of issued.slice(0, -1)) {
      solver.seed(fact)
      const current = solver.solveForAdmission('reader')
      assert.equal(current?.status, 'complete')
    }
    const answer = solver.solveForAdmission('reader')
    assert.ok(answer?.status === 'complete')
    for (const fact of ['membership-hit', 'partition-hit', 'broad-hit', 'novel']) assert.ok(answer.facts.has(fact))
    const transfers = solver.workCounts().transfers
    solver.seed('refuse')
    assert.equal(solver.solveForAdmission('reader'), null)
    return transfers
  }
  try {
    assert.equal(run(false) - run(true), noise.length)
  } finally {
    if (previous === undefined) delete process.env[flag]
    else process.env[flag] = previous
  }
})

test('membership observations wake on matching facts and upgrade to a full observation', () => {
  const names = Array.from({ length: 64 }, (_, position) => `noise-${position}`)
  const candidates = new Map([...names, 'wanted', 'upgrade', 'after-upgrade'].map((name) => [name, true]))
  const scope = { observation: 'scope', candidates }
  const run = (membership: boolean) => {
    let runs = 0
    const solver = dependencyFactSolver<string, string, string>(
      {
        transfer(_read, observe, holders, key, _refuse, observeHas) {
          if (key === 'scope') {
            for (const candidate of candidates.keys()) observe(candidate)
            return new Set()
          }
          if (key === 'source') return new Set(holders('published', scope))
          if (key === 'reader') {
            runs++
            if ([...holders('full-read', scope)].length > 0) return new Set(observe('source'))
            const present = membership ? observeHas('source', 'wanted') : observe('source').has('wanted')
            return new Set(present ? ['wanted'] : [])
          }
          return new Set(key === 'upgrade' ? ['full-read'] : ['published'])
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies',
      false,
      undefined,
      undefined,
      true
    )
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    for (const name of names) {
      solver.seed(name)
      const current = solver.solveForAdmission('reader')
      assert.ok(current?.status === 'complete')
      assert.equal(current.facts.size, 0)
    }
    const afterNoise = runs
    solver.seed('wanted')
    const matched = solver.solveForAdmission('reader')
    assert.ok(matched?.status === 'complete')
    assert.deepEqual([...matched.facts], ['wanted'])
    assert.equal(runs, afterNoise + 1)
    solver.seed('upgrade')
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    solver.seed('after-upgrade')
    const upgraded = solver.solveForAdmission('reader')
    assert.ok(upgraded?.status === 'complete')
    assert.deepEqual([...upgraded.facts].sort(), [...names, 'wanted', 'after-upgrade'].sort())
    return { afterNoise, ...solver.workCounts() }
  }
  const broad = run(false)
  const selective = run(true)
  assert.equal(broad.afterNoise - selective.afterNoise, names.length)
  assert.equal(broad.transfers - selective.transfers, names.length)
  assert.equal(broad.wakePairs?.has('<unknown>→<unknown>:membership'), false)
  assert.deepEqual(selective.wakePairs?.get('<unknown>→<unknown>:membership'), {
    queued: 1,
    alreadyPending: 0,
    producerSizes: names.length + 1,
    largestProducer: names.length + 1
  })
  assert.equal(selective.wakePairs?.get('<unknown>→<unknown>:broad')?.largestProducer, names.length + 2)
})

test('a terminal presence observer avoids later producer fact transfers', () => {
  class State extends FactState<State, string, never> {
    readonly solverKey = this
    constructor(readonly name: string) {
      super()
    }
  }
  const run = (terminal: boolean) => {
    const reader = new State('reader')
    const producer = new State('producer')
    const inputs = Array.from({ length: 32 }, (_, index) => new State(`input-${index}`))
    const scope = { observation: new State('scope'), candidates: new Map(inputs.map((input) => [input, true])) }
    const solver = dependencyFactSolver<State, string, never>(
      {
        transfer(_read, observe, holders, key) {
          if (key === scope.observation) {
            for (const input of inputs) observe(input)
            return new Set()
          }
          if (key === producer) return new Set([...holders('entry', scope)].map((input) => input.name))
          if (key !== reader) return new Set(['entry'])
          if (key.size || observe(producer).size) {
            if (terminal) key.markDiscoveryOnly()
            return new Set(['present'])
          }
          return new Set()
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies',
      true
    )
    const initial = solver.solveForAdmission(reader)
    assert.ok(initial?.status === 'complete')
    assert.equal(initial.facts.size, 0)
    for (const input of inputs) {
      solver.seed(input)
      const current = solver.solveForAdmission(reader)
      assert.ok(current?.status === 'complete')
      assert.deepEqual([...current.facts], ['present'])
    }
    return solver.workCounts().transfers
  }
  assert.equal(run(false) - run(true), 31)
})

test('wake pairs distinguish new transfers from notifications to pending consumers', () => {
  const first = { kind: 'source', fact: 1 }
  const second = { kind: 'source', fact: 2 }
  const reader = { kind: 'reader', fact: 0 }
  const run = (measureWakePairs: boolean) => {
    const solver = dependencyFactSolver<typeof reader, number, never>(
      {
        transfer(read, _observe, _holders, key) {
          return new Set(key === reader ? [...read(first), ...read(second)] : [key.fact])
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies',
      false,
      undefined,
      undefined,
      measureWakePairs
    )
    const result = solver.solve(reader)
    assert.ok(result.status === 'complete')
    assert.deepEqual([...result.facts], [1, 2])
    return solver.workCounts()
  }
  const disabled = run(false)
  const enabled = run(true)
  assert.equal(disabled.wakePairs, undefined)
  assert.equal(disabled.transfers, enabled.transfers)
  assert.deepEqual(enabled.wakePairs?.get('source→reader:broad'), {
    queued: 1,
    alreadyPending: 1,
    producerSizes: 2,
    largestProducer: 1
  })
})

test('nonempty observations wake only for the first fact and preserve later full reads', () => {
  const entries = Array.from({ length: 64 }, (_, position) => `entry-${position}`)
  const candidates = new Map([...entries, 'wanted', 'upgrade', 'after-upgrade'].map((name) => [name, true]))
  const scope = { observation: 'scope', candidates }
  const run = (selective: boolean) => {
    let runs = 0
    const solver = dependencyFactSolver<string, string, string>(
      {
        transfer(_read, observe, holders, key, _refuse, observeHas, _readUnion, _need, observeNonempty) {
          if (key === 'scope') {
            for (const candidate of candidates.keys()) observe(candidate)
            return new Set()
          }
          if (key === 'entries') return new Set(holders('entry', scope))
          if (key === 'reader') {
            runs++
            if ([...holders('upgrade', scope)].length) return new Set(['present', 'wanted', ...observe('entries')])
            const present = selective ? observeNonempty('entries') : observe('entries').size !== 0
            const wanted = observeHas('entries', 'wanted')
            return new Set([...(present ? ['present'] : []), ...(wanted ? ['wanted'] : [])])
          }
          return new Set([key === 'upgrade' ? 'upgrade' : 'entry'])
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies'
    )
    const readFacts = () => {
      const result = solver.solveForAdmission('reader')
      assert.ok(result?.status === 'complete')
      return result.facts
    }
    assert.equal(readFacts().size, 0)
    for (const name of entries) {
      solver.seed(name)
      assert.deepEqual([...readFacts()], ['present'])
    }
    const afterEntries = runs
    solver.seed('wanted')
    assert.deepEqual([...readFacts()], ['present', 'wanted'])
    assert.equal(runs, afterEntries + 1)
    solver.seed('upgrade')
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    solver.seed('after-upgrade')
    assert.ok(readFacts().has('after-upgrade'))
    return { afterEntries, transfers: solver.workCounts().transfers }
  }
  const broad = run(false)
  const selective = run(true)
  assert.equal(broad.afterEntries - selective.afterEntries, entries.length - 1)
  assert.equal(broad.transfers - selective.transfers, entries.length - 1)
})

test('nonempty discovery still requires a complete producer to conclude absence', () => {
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(_read, _observe, _holders, key, refuse, _has, _union, _need, nonempty) {
        if (key === 'open') refuse()
        return new Set(key === 'caller' && nonempty('open') ? ['occupied'] : [])
      },
      seal(_read, _observe, _holders, key, _has, _union, need, nonempty) {
        if (key === 'caller' && !nonempty('open')) need('open')
        return { locallyComplete: true }
      }
    },
    'all-dependencies'
  )
  assert.equal(solver.solveForAdmission('caller'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('caller'), [['caller', 'open']])
})

test('a later required read propagates a refusal through a membership observation', () => {
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(_read, _observe, _holders, key, refuse, observeHas) {
        if (key === 'refused') {
          refuse()
          return new Set(['present'])
        }
        return new Set(observeHas('refused', 'present') ? ['seen'] : [])
      },
      seal(read, _observe, _holders, key, observeHas) {
        if (key === 'observer' && observeHas('refused', 'present')) read('refused')
        return { locallyComplete: true }
      }
    },
    'all-dependencies'
  )
  assert.equal(solver.solveForAdmission('observer'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('observer'), [['observer', 'refused']])
})

test('required union-only observers skip duplicate facts and wake for the first novel fact', () => {
  const repeated = Array.from({ length: 64 }, (_, position) => `value-${position}`)
  const initial = [...repeated, 'same-batch-duplicate', 'after-upgrade']
  const candidates = new Map([...repeated, 'novel-batch', 'upgrade', 'after-upgrade'].map((key) => [key, true]))
  const scope = { observation: 'scope', candidates }
  const run = (unionOnly: boolean) => {
    let runs = 0
    const solver = dependencyFactSolver<string, string, string>(
      {
        transfer(read, observe, holders, key, _refuse, _observeHas, readUnion) {
          if (key === 'scope') {
            for (const candidate of candidates.keys()) observe(candidate)
            return new Set()
          }
          if (key === 'first') return new Set(initial)
          if (key === 'second') {
            const facts = new Set(holders('published', scope))
            if (facts.delete('novel-batch')) {
              facts.add('same-batch-duplicate')
              facts.add('novel')
            }
            return facts
          }
          if (key === 'reader') {
            runs++
            const upgraded = [...holders('upgrade', scope)].length > 0
            const from = unionOnly && !upgraded ? readUnion : read
            const second = from('second')
            const facts = new Set([...from('first'), ...second])
            if (upgraded && second.has('after-upgrade')) facts.add('tested')
            return facts
          }
          return new Set([key === 'upgrade' ? 'upgrade' : 'published'])
        },
        seal: () => ({ locallyComplete: true })
      },
      'all-dependencies'
    )
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    for (const fact of repeated) {
      solver.seed(fact)
      const current = solver.solveForAdmission('reader')
      assert.ok(current?.status === 'complete')
      assert.deepEqual([...current.facts], initial)
    }
    const afterDuplicates = runs
    solver.seed('novel-batch')
    const novel = solver.solveForAdmission('reader')
    assert.ok(novel?.status === 'complete')
    assert.deepEqual([...novel.facts], [...initial, 'novel'])
    assert.equal(runs, afterDuplicates + 1)
    solver.seed('upgrade')
    assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
    solver.seed('after-upgrade')
    const upgraded = solver.solveForAdmission('reader')
    assert.ok(upgraded?.status === 'complete')
    assert.deepEqual([...upgraded.facts], [...initial, 'novel', 'tested'])
    return { afterDuplicates, ...solver.workCounts() }
  }
  const ordinary = run(false)
  const selective = run(true)
  assert.equal(ordinary.afterDuplicates - selective.afterDuplicates, repeated.length)
  assert.equal(ordinary.transfers - selective.transfers, repeated.length)
})

test('a permanently refused dependency still rejects a required union-only observer', () => {
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(_read, _observe, _holders, key, refuse, _observeHas, readUnion) {
        if (key === 'reader') return new Set(readUnion('refused'))
        refuse()
        return new Set(['present'])
      },
      seal: () => ({ locallyComplete: true })
    },
    'all-dependencies'
  )
  assert.equal(solver.solveForAdmission('reader'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('reader'), [['reader', 'refused']])
})

test('a seal can widen its transfer without discovering a dependency', () => {
  for (const scoped of [false, true]) {
    let widened = false
    const solver = dependencyFactSolver<string, string, string>(
      {
        transfer(read, _observe, _holders, key) {
          return key === 'read' ? read('slot') : new Set(widened ? ['initial', 'later'] : ['initial'])
        },
        seal(read, _observe, _holders, key) {
          if (key === 'read') read('slot')
          if (key === 'slot' && !widened) {
            widened = true
            return { locallyComplete: false, revisitTransfer: true }
          }
          return { locallyComplete: true, seed: true }
        }
      },
      'all-dependencies'
    )
    const result = scoped ? solver.solveForAdmission('read') : solver.solve('read')
    assert.ok(result?.status === 'complete')
    assert.deepEqual([...result.facts], ['initial', 'later'])
    assert.equal(solver.workCounts().transfers, 5)
  }
})

test('scoped admission discovers observations appended by a woken transfer', () => {
  const solver = dependencyFactSolver<string, string, never>(
    {
      transfer(_read, observe, _holders, key) {
        if (key !== 'query') return new Set([key])
        if (!observe('first').has('first')) return new Set()
        if (!observe('second').has('second')) return new Set()
        return observe('third')
      },
      seal: () => ({ locallyComplete: true, seed: true })
    },
    'all-dependencies'
  )
  const result = solver.solveForAdmission('query')
  assert.ok(result?.status === 'complete')
  assert.deepEqual([...result.facts], ['third'])
})

test('a resumed admission discovers dependencies added by a seal-driven transfer', () => {
  let widened = false
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(read, observe, _holders, key) {
        if (key !== 'root') return new Set([key])
        observe('initial')
        return widened ? read('late') : new Set()
      },
      seal(_read, _observe, _holders, key) {
        if (key === 'root' && !widened) {
          widened = true
          return { locallyComplete: false, revisitTransfer: true }
        }
        return { locallyComplete: key !== 'late', causes: key === 'late' ? ['opaque late input'] : [] }
      }
    },
    'all-dependencies'
  )
  const result = solver.solveForAdmission('root')
  assert.equal(result?.status, 'refused')
  assert.deepEqual(result?.explain(), [{ kind: 'opaque', root: 'late', cause: 'opaque late input', path: ['root', 'late'] }])
})

test('completeness-only required edges skip fact wakes and can upgrade to full reads', () => {
  const sources = ['first', 'upgrade', 'later', 'abort']
  const scope = { observation: 'scope', candidates: new Map(sources.map((source) => [source, true])) }
  let readerRuns = 0
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(read, observe, holders, key, refuse, _observeHas, _readUnion, need) {
        switch (key) {
          case 'scope':
            for (const source of sources) observe(source)
            return new Set()
          case 'reader':
            readerRuns++
            need('writer')
            return [...holders('upgrade', scope)].length ? new Set(read('writer')) : new Set(['initial'])
          case 'writer':
            if ([...holders('abort', scope)].length) refuse()
            return new Set(holders('published', scope))
          default:
            return new Set([key === 'upgrade' || key === 'abort' ? key : 'published'])
        }
      },
      seal: () => ({ locallyComplete: true })
    },
    'all-dependencies'
  )
  assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
  const baseline = readerRuns
  solver.seed('first')
  assert.equal(solver.solveForAdmission('reader')?.status, 'complete')
  assert.equal(readerRuns, baseline)
  solver.seed('upgrade')
  const upgraded = solver.solveForAdmission('reader')
  assert.ok(upgraded?.status === 'complete')
  assert.deepEqual([...upgraded.facts], ['initial', 'first'])
  solver.seed('later')
  const later = solver.solveForAdmission('reader')
  assert.ok(later?.status === 'complete')
  assert.deepEqual([...later.facts], ['initial', 'first', 'later'])
  solver.seed('abort')
  assert.equal(solver.solveForAdmission('reader'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('reader'), [['reader', 'writer']])
})

test('completeness-only edges propagate permanent refusal without a fact notification', () => {
  let runs = 0
  const solver = dependencyFactSolver<string, string, string>(
    {
      transfer(_read, _observe, _holders, key, refuse, _observeHas, _readUnion, need) {
        if (key === 'reader') {
          runs++
          need('unavailable')
          return new Set(['initial'])
        }
        refuse()
        return new Set(['ignored'])
      },
      seal: () => ({ locallyComplete: true })
    },
    'all-dependencies'
  )
  assert.equal(solver.solveForAdmission('reader'), null)
  assert.equal(runs, 1)
  assert.deepEqual(solver.permanentRefusalPathsOf('reader'), [['reader', 'unavailable']])
})

test('required multi-key partition readers react to matching and wildcard facts without losing completion or broad reads', () => {
  const sources = ['noise', 'first', 'batch', 'wildcard', 'upgrade', 'later', 'abort']
  const scope = { observation: 'scope', candidates: new Map(sources.map((source) => [source, true])) }
  const partitionOf = (fact: string): string | undefined =>
    fact === 'wildcard' ? undefined : fact === 'first' ? 'first' : fact.startsWith('wanted') ? 'second' : 'other'
  let runs = 0
  const solver = dependencyFactSolver<string, string, string>(
    {
      factPartition: (_, fact) => partitionOf(fact),
      transfer(read, observe, holders, key, refuse) {
        switch (key) {
          case 'scope':
            for (const source of sources) observe(source)
            return new Set()
          case 'reader': {
            runs++
            const facts = read('writer', 'first')
            read('writer', 'second')
            if ([...holders('upgrade', scope)].length) return new Set(read('writer'))
            return new Set([...facts].filter((fact) => partitionOf(fact) !== 'other'))
          }
          case 'writer': {
            if ([...holders('abort', scope)].length) refuse()
            const facts = new Set(holders('published', scope))
            if (facts.delete('batch')) {
              facts.add('batch-unrelated')
              facts.add('wanted-batch')
            }
            return facts
          }
          default:
            return new Set([key === 'upgrade' || key === 'abort' ? key : 'published'])
        }
      },
      seal: () => ({ locallyComplete: true })
    },
    'all-dependencies'
  )
  const result = () => {
    const solved = solver.solveForAdmission('reader')
    assert.ok(solved?.status === 'complete')
    return [...solved.facts]
  }
  assert.deepEqual(result(), [])
  const initialRuns = runs
  solver.seed('noise')
  assert.deepEqual(result(), [])
  assert.equal(runs, initialRuns)
  solver.seed('first')
  assert.deepEqual(result(), ['first'])
  const firstRuns = runs
  assert.ok(firstRuns > initialRuns)
  solver.seed('batch')
  assert.deepEqual(result(), ['first', 'wanted-batch'])
  assert.ok(runs > firstRuns)
  solver.seed('wildcard')
  assert.deepEqual(result(), ['first', 'wanted-batch', 'wildcard'])
  solver.seed('upgrade')
  assert.deepEqual(result(), ['first', 'wanted-batch', 'wildcard', 'noise', 'batch-unrelated'])
  solver.seed('later')
  assert.deepEqual(result(), ['first', 'wanted-batch', 'wildcard', 'noise', 'batch-unrelated', 'later'])
  solver.seed('abort')
  assert.equal(solver.solveForAdmission('reader'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('reader'), [['reader', 'writer']])
})

test('partitioned observations only require the producer when the completed proof selects it', () => {
  const sources = ['other', 'wildcard', 'abort', 'wanted']
  const scope = { observation: 'scope', candidates: new Map(sources.map((source) => [source, true])) }
  let readerRuns = 0
  const solver = dependencyFactSolver<string, string, string>(
    {
      factPartition: (_, fact) => (fact === 'wildcard' ? undefined : fact),
      transfer(_read, observe, holders, key, refuse) {
        if (key === 'scope') {
          for (const source of sources) observe(source)
          return new Set()
        }
        if (key === 'reader') {
          readerRuns++
          return new Set([...observe('writer', 'wanted')].filter((fact) => fact !== 'other'))
        }
        if (key === 'writer') {
          if ([...holders('abort', scope)].length) refuse()
          return new Set(holders('published', scope))
        }
        return new Set([key === 'abort' ? 'abort' : 'published'])
      },
      seal(_read, observe, _holders, key, _observeHas, _readUnion, need) {
        if (key === 'reader' && observe('writer', 'wanted').has('wanted')) need('writer')
        return { locallyComplete: true }
      }
    },
    'all-dependencies'
  )
  const result = () => {
    const solved = solver.solveForAdmission('reader')
    assert.ok(solved?.status === 'complete')
    return [...solved.facts]
  }
  assert.deepEqual(result(), [])
  const initialRuns = readerRuns
  solver.seed('other')
  assert.deepEqual(result(), [])
  assert.equal(readerRuns, initialRuns)
  solver.seed('wildcard')
  assert.deepEqual(result(), ['wildcard'])
  solver.seed('abort')
  assert.deepEqual(result(), ['wildcard'])
  solver.seed('wanted')
  assert.equal(solver.solveForAdmission('reader'), null)
  assert.deepEqual(solver.permanentRefusalPathsOf('reader'), [['reader', 'writer']])
})

test('prefix observations filter batches and preserve wildcard and broad-read notifications', () => {
  const sources = ['other', 'batch', 'wildcard', 'upgrade', 'later']
  const scope = { observation: 'scope', candidates: new Map(sources.map((source) => [source, true])) }
  const readers = ['long-reader', 'short-reader']
  const wakes: string[] = []
  const solver = dependencyFactSolver<string, string, string>(
    {
      factPartition: (_, fact) => (fact === 'wildcard' ? undefined : fact),
      transfer(_read, observe, holders, key) {
        if (key === 'root') {
          for (const reader of readers) observe(reader)
          return new Set()
        }
        if (key === 'scope') {
          for (const source of sources) observe(source)
          return new Set()
        }
        if (key === 'writer') {
          return new Set(
            [...holders('published', scope)].flatMap((source) =>
              source === 'batch' ? ['unrelated-batch', 'wanted-one', 'way-two'] : [source]
            )
          )
        }
        if (key === 'long-reader') {
          wakes.push(key)
          if ([...holders('upgrade', scope)].length) return new Set(observe('writer'))
          return new Set([...observe('writer', { prefix: 'wanted' })].filter((fact) => fact === 'wildcard' || fact.startsWith('wanted')))
        }
        if (key === 'short-reader') {
          wakes.push(key)
          return new Set([...observe('writer', { prefix: 'wa' })].filter((fact) => fact === 'wildcard' || fact.startsWith('wa')))
        }
        return new Set([key === 'upgrade' ? 'upgrade' : 'published'])
      },
      seal: () => ({ locallyComplete: true })
    },
    'all-dependencies'
  )
  const run = (source: string): string[] => {
    wakes.length = 0
    solver.seed(source)
    solver.solveForAdmission('root')
    return wakes.slice().sort()
  }
  solver.solveForAdmission('root')
  assert.deepEqual(run('other'), [])
  assert.deepEqual(run('batch'), readers)
  assert.deepEqual(run('wildcard'), readers)
  assert.deepEqual(run('upgrade'), ['long-reader'])
  assert.deepEqual(run('later'), ['long-reader'])
})

test('scoped holder subscriptions wake only matching owners in original order', () => {
  const first = {
    observation: 'first-scope',
    candidates: new Map([
      ['first', true],
      ['shared', true]
    ])
  }
  const second = {
    observation: 'second-scope',
    candidates: new Map([
      ['second', true],
      ['shared', true]
    ])
  }
  const wakeups: string[] = []
  const empty = new Set<string>()
  const held = new Set(['held'])
  const change = new Set(['change'])
  const solver = dependencyFactSolver<string, string, string>(
    (key) => ({
      transfer: (_read, _observe, holdersOf) => {
        switch (key) {
          case 'scoped': {
            wakeups.push(key)
            const control = new Set(holdersOf('change'))
            if (control.has('promote:enabled')) return new Set(holdersOf('held'))
            const facts = new Set(holdersOf('held', first))
            if (control.has('extend:enabled')) for (const holder of holdersOf('held', second)) facts.add(holder)
            return facts
          }
          case 'global':
            wakeups.push(key)
            return new Set(holdersOf('held'))
          case 'first-scope':
          case 'second-scope':
          case 'sink':
            return empty
          case 'extend:enabled':
          case 'promote:enabled':
            return change
          default:
            return held
        }
      },
      seal: () => ({ locallyComplete: true })
    }),
    'all-dependencies'
  )
  solver.solveForAdmission('scoped')
  const publish = (name: string) => {
    wakeups.length = 0
    solver.seed(name)
    solver.solve('sink')
    return [...wakeups]
  }
  assert.deepEqual(publish('unrelated'), [])
  solver.solve('global')
  assert.deepEqual(publish('first'), ['scoped', 'global'])
  assert.deepEqual(publish('outside'), ['global'])
  publish('extend:enabled')
  assert.deepEqual(publish('second'), ['scoped', 'global'])
  assert.deepEqual(publish('shared'), ['scoped', 'global'])
  publish('promote:enabled')
  assert.deepEqual(publish('new-global'), ['scoped', 'global'])
  const result = solver.solve('scoped')
  assert.ok(result.status === 'complete')
  assert.deepEqual([...result.facts], ['first', 'second', 'shared', 'unrelated', 'outside', 'new-global'])
})

test('discovering an empty dependency does not replay the current transfer', () => {
  let rootTransfers = 0
  const solver = dependencyFactSolver<string, string, string>(
    (key) => ({
      transfer: (read) => {
        if (key === 'root') {
          rootTransfers++
          read('empty')
        }
        return new Set<string>()
      },
      seal: (read) => {
        if (key === 'root') read('empty')
        return { locallyComplete: true }
      }
    }),
    'all-dependencies'
  )
  assert.equal(solver.solve('root').status, 'complete')
  assert.equal(rootTransfers, 1)
})

test('admission stops on a permanent required refusal and preserves pending transfers for other roots', () => {
  let branchTransfers = 0
  let observerTransfers = 0
  const solver = dependencyFactSolver<string, string, string>(
    (key) => ({
      transfer: (read, observe, holdersOf, _key, refuse) => {
        if (key === 'root') {
          read('required')
          read('branch')
        } else if (key === 'required') read('opaque')
        else if (key === 'second-root') read('transfer-opaque')
        else if (key === 'transfer-opaque') refuse()
        else if (key === 'observer') {
          observerTransfers++
          return new Set(observe('opaque'))
        } else if (key === 'index-reader') return new Set(holdersOf('partial fact'))
        else if (key === 'branch') branchTransfers++
        return new Set(key === 'opaque' ? ['partial fact'] : [])
      },
      seal: () =>
        key === 'opaque' || key === 'transfer-opaque' ? { locallyComplete: false, causes: ['opaque cause'] } : { locallyComplete: true }
    }),
    'all-dependencies',
    false,
    (key) => key === 'opaque'
  )

  assert.equal(solver.solveForAdmission('root'), null)
  assert.equal(solver.solveForAdmission('second-root'), null)
  assert.equal(branchTransfers, 0)
  const observer = solver.solveForAdmission('observer')
  assert.equal(observer?.status, 'complete')
  if (observer?.status === 'complete') assert.deepEqual([...observer.facts], ['partial fact'])
  assert.equal(branchTransfers, 0)
  const settledObserverTransfers = observerTransfers
  assert.equal(solver.solveForAdmission('observer')?.status, 'complete')
  assert.equal(observerTransfers, settledObserverTransfers)
  solver.seed('opaque')
  const indexReader = solver.solveForAdmission('index-reader')
  assert.equal(indexReader?.status, 'complete')
  if (indexReader?.status === 'complete') assert.deepEqual([...indexReader.facts], ['opaque'])
  assert.ok(branchTransfers > 0)
  assert.equal(solver.solve('root').status, 'refused')
})

test('a refusal promoted during scoped sealing leaves sibling seals for later roots', () => {
  const siblings = Array.from({ length: 64 }, (_, index) => `sibling${index}`)
  const sealed: string[] = []
  const solver = dependencyFactSolver<string, string, string>(
    (key) => ({
      transfer(_read, observe) {
        if (key === 'root') {
          observe('opaque')
          for (const sibling of siblings) observe(sibling)
        }
        return new Set([key])
      },
      seal(_read, _observe, _holders, _key, _observeHas, _readUnion, need) {
        sealed.push(key)
        if (key === 'root') need('opaque')
        return { locallyComplete: true }
      }
    }),
    'all-dependencies',
    false,
    (key) => key === 'opaque'
  )

  assert.equal(solver.solveForAdmission('root'), null)
  assert.deepEqual(sealed, ['root'])
  assert.equal(solver.solveForAdmission(siblings[0]!)?.status, 'complete')
  assert.deepEqual(sealed, ['root', siblings[0]])
})

test('a requirement-only seal pass reuses the observed scope without losing refusal or fact order', () => {
  const flag = 'GEA_SOLVER_REUSE_ADMISSION_SCOPE'
  const diagnostics = 'GEA_DEBUG_INITIAL_KEY_REPLAY'
  const oldFlag = process.env[flag]
  const oldDiagnostics = process.env[diagnostics]
  const readers = Array.from({ length: 64 }, (_, index) => `reader${index}`)
  const run = (reuse: boolean, rejects: boolean, newObservation = false) => {
    process.env[flag] = reuse ? '1' : '0'
    process.env[diagnostics] = '1'
    const solver = dependencyFactSolver<string, string, string>(
      (key) => ({
        transfer(_read, observe) {
          if (key === 'root') {
            for (const reader of readers) observe(reader)
            return new Set(['first', 'second'])
          }
          return new Set([key])
        },
        seal(_read, _observe, _holders, _key, _observeHas, _readUnion, need) {
          if (key === 'root') {
            need(readers[0]!)
            if (newObservation) need('new dependency')
          }
          return { locallyComplete: true }
        }
      }),
      'all-dependencies',
      false,
      (key) => rejects && key === readers[0]
    )
    const answer = solver.solveForAdmission('root')
    return {
      status: answer?.status,
      facts: answer?.status === 'complete' ? [...answer.facts] : [],
      dependencies: [...solver.requiredDependenciesOf('root')],
      counts: solver.workCounts()
    }
  }
  try {
    const baseline = run(false, false)
    const reused = run(true, false)
    assert.equal(baseline.status, 'complete')
    assert.equal(reused.status, baseline.status)
    assert.deepEqual(reused.facts, baseline.facts)
    assert.deepEqual(reused.dependencies, [readers[0]])
    assert.deepEqual(reused.dependencies, baseline.dependencies)
    assert.equal(reused.counts.observedRequirementOnlyPasses, 1)
    assert.equal(reused.counts.observedScopeRestarts, 0)
    assert.equal(reused.counts.requiredVisits, baseline.counts.requiredVisits)
    assert.equal(baseline.counts.observedVisits - reused.counts.observedVisits, readers.length + 1)
    const expanded = run(true, false, true)
    assert.equal(expanded.status, 'complete')
    assert.deepEqual(expanded.dependencies, [readers[0], 'new dependency'])
    assert.equal(expanded.counts.observedScopeRestarts, 1)
    assert.equal(expanded.counts.observedRequirementOnlyPasses, 0)
    const refused = run(true, true)
    assert.notEqual(refused.status, 'complete')
    assert.equal(refused.counts.observedAbandonedPasses, 1)
  } finally {
    if (oldFlag === undefined) delete process.env[flag]
    else process.env[flag] = oldFlag
    if (oldDiagnostics === undefined) delete process.env[diagnostics]
    else process.env[diagnostics] = oldDiagnostics
  }
})

test('seal-only completeness edges settle producers without rerunning reader transfers', () => {
  const count = 256
  const readers = Array.from({ length: count }, (_value, index) => `reader${index}`)
  const run = (readsFacts: boolean, rejects: boolean, scoped: boolean) => {
    let transfers = 0
    const solver = dependencyFactSolver<string, string, string>(
      {
        transfer(read, _observe, _holders, key, refuse) {
          if (key === 'root') {
            for (const reader of readers) read(reader)
          } else if (key === 'producer') {
            if (rejects) refuse()
            return new Set(['producer fact'])
          } else transfers++
          return new Set(['local fact'])
        },
        seal(read, _observe, _holders, key, _observeHas, _readUnion, need) {
          if (key !== 'root' && key !== 'producer') {
            if (readsFacts) read('producer')
            else need('producer')
          }
          return { locallyComplete: !rejects || key !== 'producer', seed: true }
        }
      },
      'all-dependencies'
    )
    const result = scoped ? solver.solveForAdmission('root') : solver.solve('root')
    return { result, transfers, solver }
  }

  for (const scoped of [false, true]) {
    const { result, transfers } = run(false, false, scoped)
    assert.ok(result?.status === 'complete')
    assert.deepEqual([...result.facts], ['local fact'])
    assert.equal(transfers, count)
    const broad = run(true, false, scoped)
    assert.ok(broad.result?.status === 'complete')
    assert.deepEqual([...broad.result.facts], ['local fact'])
    if (scoped && process.env.GEA_SOLVER_BATCH_ADMISSION_INPUTS === '1') {
      assert.ok(broad.transfers >= count * 2 && broad.transfers < count * 3)
    } else assert.equal(broad.transfers, count * (scoped ? 3 : 2))

    const rejected = run(false, true, scoped)
    assert.deepEqual(rejected.solver.permanentRefusalPathsOf('root'), [['root', 'reader0', 'producer']])
    if (scoped) assert.equal(rejected.result, null)
    else assert.equal(rejected.result?.status, 'refused')
  }
})
