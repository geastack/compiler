import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { reusedNumericLoopBindingSourceTransform } from './reused-numeric-loop-binding-source-transform.js'

const source = `
  function select(active) {
    let seen = ''
    if (active) {
      for (var rows = ["a", "b"], i = 0; i < rows.length; i++) seen += rows[i]
    }
    i = { label: "node" }
    return seen + i.label
  }
  JSON.stringify([select(true), select(false)])
`
const transform = (text: string) => reusedNumericLoopBindingSourceTransform({ fileName: 'counter.js', text })

test('a dominating null reset starts a local record lifetime without changing the formal', () => {
  const input = `
    "use strict";
    function select(active, incoming, log) {
      log.push(incoming);
      incoming = null;
      if (active) incoming = { value: 7 };
      return incoming;
    }
    const log = [];
    JSON.stringify([select(true, "first", log), select(false, "second", log), select.length, log]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_incoming\w* = null/)
  assert.match(rewritten, /function select\(active, incoming, log\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const changed of [
    input.replace('"use strict";', ''),
    input.replace('incoming = null;', 'if (active) incoming = null;'),
    input.replace('return incoming;', 'return arguments[1];'),
    input.replace('return incoming;', 'return eval("incoming");'),
    input.replace('return incoming;', 'return () => incoming;'),
    input.replace('return incoming;', 'return { incoming };'),
    input.replace('return incoming;', 'incoming = function () {}; return incoming.name;')
  ]) {
    assert.equal(transform(changed), null)
  }
})

test('a guarded iteration receiver has a separate case lifetime', () => {
  const input = `
    function run(mode, read, enabled, seen) {
      switch (mode) {
        case "count":
          for (var held = 0; held < 1; held++) seen.push(held);
          break;
        case "scan":
          held = "old";
          if (enabled)
            scan: switch (mode) {
              case "scan":
                if ((held = read()))
                  for (let i = 0; i < held.length; i++) {
                    if (held[i] < 0) break scan;
                    seen.push(held[i]);
                  }
                break;
            }
          else seen.push(held);
          break;
        case "reset":
          held = 99;
          seen.push(held);
          break;
      }
    }
    const seen = [];
    run("count", () => null, true, seen);
    run("scan", () => [2, -1, 3], true, seen);
    run("scan", () => { seen.push("lookup"); return null; }, true, seen);
    run("scan", () => { throw Error("not called"); }, false, seen);
    run("reset", () => null, true, seen);
    JSON.stringify(seen);
  `
  const transformed = transform(input)
  assert.ok(transformed)
  assert.match(transformed, /const __gea_loop_held\w* = read\(\); if \(__gea_loop_held\w*\)/)
  assert.equal(runInNewContext(transformed), runInNewContext(input))
  for (const variant of [
    input.replace('seen.push(held[i]);', 'seen.push(() => held[i]);'),
    input.replace('break scan;', 'return held;'),
    input.replace('                break;\n            }', '                seen.push(held);\n                break;\n            }'),
    input.replace('case "reset":', 'case "reset":\n          seen.push(held);').replace('break;\n        case "reset"', 'case "reset"'),
    input.replace('if (enabled)', 'if (enabled) while (read())').replace('else seen.push(held);', '')
  ]) {
    assert.doesNotMatch(transform(variant) ?? variant, /const __gea_loop_held\w* = read\(\);/)
  }
})

test('a returning case keeps a call result and its captured alias together', () => {
  const input = `
    function run(mode, root) {
      switch (mode) {
        case "node":
          var held = root.cached;
          if (held) return held;
          held = root.make();
          var alias = held;
          use(() => alias.ready = true);
          return root.cached = held;
        case "key":
          held = "text";
          return held;
      }
    }
    function use(callback) { callback() }
    const root = { cached: null, make() { return { ready: false } } };
    JSON.stringify([run("node", root), run("key", root)]);
  `
  const transformed = transform(input)
  assert.ok(transformed)
  assert.match(transformed, /const __gea_loop_held\w* = root\.make\(\)/)
  assert.match(transformed, /var alias = __gea_loop_held\w*/)
  assert.equal(runInNewContext(transformed), runInNewContext(input))
  for (const variant of [
    input.replace('alias.ready = true', 'held.ready = true'),
    input.replace('return root.cached = held;', 'root.cached = held;'),
    input.replace('switch (mode)', 'while (mode) switch (mode)'),
    input
      .replace('switch (mode)', 'try { switch (mode)')
      .replace('      }\n    }\n    function use', '      } } finally { root.observed = held; }\n    }\n    function use')
  ]) {
    assert.doesNotMatch(transform(variant) ?? variant, /const __gea_loop_held\w* = root\.make\(\)/)
  }
})

test('a returned record gets its own binding after overwriting a formal', () => {
  const input = `
    "use strict";
    function link(tag, queue) {
      tag = { tag: tag, next: null };
      const last = queue.tail;
      last === null
        ? (queue.tail = tag.next = tag)
        : ((tag.next = last.next), (last.next = tag), (queue.tail = tag));
      return tag;
    }
    const queue = { tail: null };
    const first = link(1, queue);
    const second = link(2, queue);
    JSON.stringify([first.tag, second.tag, first.next === second, second.next === first, queue.tail === second]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_tag\S*\s*=\s*\{ tag: tag, next: null \}/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('const last = queue.tail;', 'const last = queue.tail; const capture = () => tag;')), null)
  assert.equal(transform(input.replace('const last = queue.tail;', 'const last = queue.tail; void arguments[0];')), null)
  assert.equal(transform(input.replace('const last = queue.tail;', 'const last = queue.tail; tag = queue.tail;')), null)
  assert.equal(transform(input.replace('"use strict";', '')), null)
})

test('a guarded receiver after a case-local store gets a separate lifetime', () => {
  const input = `
    function run(mode, root) {
      switch (mode) {
        case 0:
          var held = root.lanes;
          return held & 1;
        case 1:
          held = root.active;
          if (held) root.seen++;
          held = root.state;
          null !== held && (held.rendering = null, held.tail = null);
          break;
      }
    }
    const root = { lanes: 3, active: true, seen: 0, state: { rendering: 1, tail: 2 } };
    const lane = run(0, root);
    run(1, root);
    JSON.stringify([lane, root]);
  `
  const transformed = transform(input)
  assert.ok(transformed)
  assert.match(transformed, /const __gea_loop_held\w* = root\.state/)
  assert.equal(runInNewContext(transformed), runInNewContext(input))
  for (const variant of [
    input.replace('held = root.state;', 'root.read = () => held; held = root.state;'),
    input.replace('break;', 'case 2: return held;'),
    input.replace('held.tail = null', 'held.tail = eval("held")'),
    input.replace('switch (mode)', 'while (mode) switch (mode)')
  ]) {
    assert.doesNotMatch(transform(variant) ?? variant, /const __gea_loop_held\w* = root\.state/)
  }
})

test('a later bind result stays in its returning branch without replacing the earlier task snapshot', () => {
  const input = `
    function plan(root, choose, publish, cancel) {
      var held = root.current;
      if (choose) {
        if (held !== null) cancel(held);
        held = root.worker.bind(null, root, held);
        root.current = publish(held);
        return root.current;
      }
      if (held !== null) cancel(held);
    }
    const trace = [];
    const old = { id: 'old' };
    const root = {
      current: old,
      get worker() { trace.push('lookup'); return (root, held) => root.current.id + ':' + held.id; }
    };
    const publish = (next) => ({ id: next() });
    const cancel = (task) => trace.push(task.id);
    plan(root, false, publish, cancel);
    plan(root, true, publish, cancel);
    JSON.stringify([trace, root.current.id]);
  `
  const transformed = transform(input)
  assert.ok(transformed)
  assert.match(transformed, /const __gea_loop_held\w* = root\.worker\.bind\(null, root, held\)/)
  assert.equal(runInNewContext(transformed), runInNewContext(input))
  for (const variant of [
    input.replace('return root.current;', 'if (root.done) return root.current;'),
    input.replace('root.current = publish(held);', 'root.current = publish(() => held);'),
    input.replace('root.current = publish(held);', 'held = publish(held);')
  ]) {
    assert.doesNotMatch(transform(variant) ?? variant, /const __gea_loop_held\w* = root\.worker\.bind/)
  }
})

test('a terminal Boolean choice preserves the preceding receiver lifetime', () => {
  const input = `
    function run(root, ok, fail) {
      var receiver = root.node;
      receiver.data = 1;
      ok ? (receiver.data += 1, receiver = !0) : (receiver = !1);
      receiver || fail();
    }
    const root = { node: {} };
    const writes = [];
    run(root, true, () => writes.push('unexpected'));
    writes.push(root.node.data);
    run(root, false, () => writes.push(root.node.data));
    JSON.stringify(writes);
  `
  const result = transform(input)
  assert.ok(result)
  assert.match(result, /const __gea_loop_receiver\w* = ok/)
  assert.match(result, /receiver\.data \+= 1/)
  assert.equal(runInNewContext(result), runInNewContext(input))
  for (const variant of [
    input.replace('receiver.data = 1;', 'root.read = () => receiver; receiver.data = 1;'),
    input.replace('receiver || fail();', 'receiver || fail(receiver);'),
    input.replace('receiver = !1', 'fail()'),
    input.replace('receiver.data += 1,', 'eval("receiver"), receiver.data += 1,'),
    input.replace('var receiver', 'const receiver'),
    input.replace('ok ? (', 'while (ok) { ok ? (').replace('receiver || fail();', 'receiver || fail(); }')
  ]) {
    assert.doesNotMatch(transform(variant) ?? variant, /const __gea_loop_receiver\w* = ok/)
  }
})

test('a loop member snapshot keeps its storage separate from an independently reset task', () => {
  const input = `
    'use strict';
    function run(root, enter) {
      const seen = [];
      for (var pending = root.pending, mask = root.mask, lane = enter ? 1 : 0; lane; lane = 0)
        if ((lane & pending) === 0 || (lane & mask) !== 0) seen.push(lane);
      mask = root.task;
      if (mask !== null) seen.push(mask.id);
      if (enter) {
        mask = root.next.bind(root);
        seen.push(mask());
      }
      return seen;
    }
    let reads = 0;
    const root = { pending: 1, get mask() { reads++; return 1; }, task: { id: 2 }, next() { return this.task.id + 1; } };
    JSON.stringify([run(root, true), run(root, false), reads]);
  `
  const output = transform(input) ?? input
  const snapshot = output.match(/(__gea_loop_mask\w*) = root\.mask/)?.[1]
  assert.ok(snapshot)
  assert.ok(output.includes(`(lane & ${snapshot})`))
  assert.ok(output.includes('var mask = root.task'))
  assert.equal(runInNewContext(output), runInNewContext(input))

  for (const candidate of [
    input.replace('seen.push(lane)', 'seen.push(() => mask)'),
    input.replace('mask = root.task;', 'if (enter) mask = root.task;'),
    input.replace('mask = root.task;', 'mask = mask.task;')
  ]) {
    assert.doesNotMatch(transform(candidate) ?? candidate, /__gea_loop_mask/)
  }
})

test('successive guarded field snapshots keep the final chained assignment in its original cell', () => {
  const input = `
    'use strict';
    const seen = [];
    let active;
    function prepare(root) {
      var handle = root.timer;
      -1 !== handle && ((root.timer = -1), seen.push(handle));
      handle = root.pending;
      null !== handle && ((root.pending = null), handle());
      seen.push('next');
      active = handle = root.create();
      return handle;
    }
    const root = {
      get timer() { seen.push('timer'); return 7; },
      set timer(value) { seen.push(value); },
      get pending() { seen.push('pending'); return () => seen.push('cancel'); },
      set pending(value) { seen.push(value); },
      create() { return { id: 8 }; }
    };
    JSON.stringify([prepare(root) === active, prepare({ timer: -1, pending: null, create: root.create }).id, seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /var handle, __gea_loop_handle\w* = root\.timer/)
  assert.match(output, /const __gea_loop_handle\w* = root\.pending/)
  assert.ok(output.includes('active = handle = root.create()'))
  assert.equal(runInNewContext(output), runInNewContext(input))

  for (const candidate of [
    input.replace('seen.push(handle)', 'seen.push(() => handle)'),
    input.replace('handle = root.pending;', 'if (root.timer !== -1) handle = root.pending;'),
    input.replace('active = handle = root.create();', 'active = handle = root.create(handle);')
  ])
    assert.doesNotMatch(transform(candidate) ?? candidate, /var handle, __gea_loop_handle/)
})

test('a terminal guarded call uses its own snapshot of a reused local', () => {
  const input = `
    'use strict';
    const seen = [];
    function deliver(payload) { seen.push(payload.id); }
    function run(first, second, incoming) {
      if (first) {
        var scratch = true;
        for (let i = 0; i < 2; i++) {
          if (scratch) { seen.push('flag'); break; }
        }
      }
      if (second) {
        scratch = { id: 'old' };
        seen.push(scratch.id);
        const selected = incoming;
        scratch = selected;
        seen.push('between');
        second && null !== scratch && deliver(scratch);
      }
    }
    run(true, true, { id: 'incoming' });
    run(false, true, null);
    run(true, false, null);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  const snapshot = output.match(/const (__gea_loop_scratch\w*) = selected/)?.[1]
  assert.ok(snapshot)
  assert.ok(output.includes(`null !== ${snapshot} && deliver(${snapshot})`))
  assert.equal(runInNewContext(output), runInNewContext(input))

  for (const candidate of [
    input.replace("seen.push('between');", 'seen.push(() => scratch);'),
    input.replace('deliver(scratch);', 'deliver(scratch); } seen.push(scratch); if (false) {'),
    input.replace('if (second) {', 'for (let i = 0; second && i < 2; i++) {'),
    input.replace('scratch = selected;', 'if (first) scratch = selected;')
  ])
    assert.doesNotMatch(transform(candidate) ?? candidate, /const __gea_loop_scratch\w* = selected/)
})

test('a private sequential collection overwrite starts independent storage', () => {
  const input = `
    function run(active, first, second) {
      const seen = [];
      if (active) {
        var records = first;
        if (records !== null)
          for (let i = 0; i < records.length; i++) seen.push(records[i].name);
        seen.push('between');
        records = second;
        if (null !== records)
          for (let i = 0; i < records.length; i++) seen.push((0, records[i])());
      }
      return seen;
    }
    JSON.stringify([run(true, [{name: 'record'}], [() => 'event']), run(true, null, null), run(false, null, null)]);
  `
  const output = transform(input) ?? input
  const snapshot = output.match(/const (__gea_loop_records\w*) = second/)?.[1]
  assert.ok(snapshot)
  assert.ok(output.includes(`(0, ${snapshot}[i])()`))
  assert.ok(output.includes('records[i].name'))
  assert.equal(runInNewContext(output), runInNewContext(input))

  for (const candidate of [
    input.replace("seen.push('between');", 'seen.push(() => records.length);'),
    input.replace('records = second;', 'if (active) records = second;'),
    input.replace('records = second;', '(records = second);'),
    input.replace('return seen;', 'return [seen, records.length];'),
    input.replace("seen.push('between');", "eval('records');")
  ]) {
    assert.doesNotMatch(transform(candidate) ?? candidate, /const __gea_loop_records\w* = second/)
  }
})

test('a switch guard uses separate storage for a member and its eventual Boolean result', () => {
  const input = `
    'use strict';
    function accepts(node, event) {
      var props = node.props;
      region: switch (event) {
        case 'tap':
          (props = !props.disabled) ||
            ((node = node.tag), (props = !('button' === node || 'input' === node)));
          node = !props;
          break region;
        default:
          node = false;
      }
      if (node) return false;
      return true;
    }
    const seen = [];
    function make(tag, disabled) {
      return { props: { disabled }, get tag() { seen.push(tag); return tag; } };
    }
    const values = [accepts(make('button', true), 'tap'), accepts(make('input', false), 'tap'),
                    accepts(make('div', true), 'tap'), accepts(make('button', true), 'move')];
    JSON.stringify([values, seen]);
  `
  const output = transform(input) ?? input
  const member = output.match(/(__gea_loop_node\w*) = node\.tag/)?.[1]
  assert.ok(member)
  assert.ok(output.includes(`'button' === ${member}`))
  assert.ok(!output.includes(`if (${member})`))
  assert.equal(runInNewContext(output), runInNewContext(input))
})

test('a guarded enumeration switch reads one snapshot and retains the original scratch store', () => {
  const input = `
    'use strict';
    const trace = [];
    function pick(props) {
      var scratch = 'original';
      var result = null;
      for (var key in props)
        if (props.hasOwnProperty(key) && ((scratch = props[key]), null != scratch))
          switch (key) {
            case 'value': result = scratch; break;
            default: trace.push(scratch);
          }
      return [result, scratch === undefined ? 'undefined' : scratch];
    }
    const inherited = Object.create({ value: 'inherited' });
    const defined = { get value() { trace.push('defined-get'); return 'picked'; } };
    const missing = { get value() { trace.push('missing-get'); return undefined; } };
    const values = [pick(inherited), pick(defined), pick(missing)];
    JSON.stringify([values, trace]);
  `
  const output = transform(input) ?? input
  const snapshot = output.match(/const (__gea_loop_scratch\w*) = props\[key\]/)?.[1]
  assert.ok(snapshot)
  assert.ok(output.includes(`scratch = ${snapshot}; if (null != ${snapshot}) switch`))
  assert.ok(output.includes(`result = ${snapshot}`))
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '[[[null,"original"],["picked","picked"],[null,"undefined"]],["defined-get","missing-get"]]')
  for (const candidate of [
    input.replace('result = scratch; break', "scratch = 'changed'; result = scratch; break"),
    input.replace('var result = null;', "var result = null; const overwrite = () => { scratch = 'changed'; };"),
    input.replace('var result = null;', "var result = null; eval('scratch');")
  ]) {
    assert.doesNotMatch(transform(candidate) ?? candidate, /const __gea_loop_scratch/)
  }
})

test('a tag-guarded member callback keeps its receiver separate from an earlier peer', () => {
  const input = `
    const calls = [];
    function clean(node) { calls.push(['clean', node === undefined ? 'undefined' : node]); }
    function retire(row) {
      var peer = row.peer;
      null !== peer && calls.push(['peer', peer]);
      5 === row.tag && ((peer = row.value), null !== peer && clean(peer));
      calls.push('done');
    }
    for (const [tag, value] of [[5, 1], [6, 2], [5, null], [5, undefined], [5, 'throw']]) {
      const row = {
        peer: 'previous',
        get tag() { calls.push('tag'); return tag; },
        get value() { calls.push('value'); if (value === 'throw') throw Error(value); return value; }
      };
      try { retire(row); } catch (error) { calls.push(error.message); }
    }
    JSON.stringify(calls);
  `
  const actual = transform(input)
  assert.ok(actual)
  assert.ok(actual.includes('if (5 === row.tag) { const __gea_loop_peer = row.value;'))
  assert.ok(actual.includes('if (null !== __gea_loop_peer) clean(__gea_loop_peer);'))
  assert.equal(runInNewContext(actual), runInNewContext(input))
  for (const observation of ['calls.push(peer);', 'calls.push(() => peer);']) {
    const observed = input.replace("calls.push('done');", observation)
    assert.ok(!transform(observed)?.includes('const __gea_loop_peer = row.value;'))
  }
})

test('terminal queue snapshots preserve flush, reset, callbacks and abrupt completion', () => {
  const input = `
    'use strict';
    const calls = [];
    let pending = null, queue = null, mode = '';
    function flush() { calls.push('flush'); if (mode === 'flush-error') throw Error('flush'); }
    function restore(value) {
      calls.push([value, pending, queue]);
      if (mode === 'restore-error') throw Error('restore');
    }
    function batch(callback, value) {
      try { return callback(value); }
      finally {
        if (pending !== null || queue !== null)
          if ((flush(), pending && ((value = pending), (callback = queue),
              (queue = pending = null), restore(value), callback)))
            for (value = 0; value < callback.length; value++) restore(callback[value]);
      }
    }
    for (mode of ['normal', 'no-target', 'flush-error', 'restore-error', 'callback-error']) {
      pending = mode === 'no-target' ? null : 'first';
      queue = ['second', 'third'];
      try {
        calls.push(batch((arg) => {
          if (mode === 'callback-error') throw Error('callback');
          return arg;
        }, 'argument'));
      } catch (error) { calls.push(error.message); }
      calls.push([pending, queue]);
    }
    JSON.stringify(calls);
  `
  const actual = transform(input)
  assert.ok(actual)
  assert.ok(actual.includes('const __gea_loop_value = pending; const __gea_loop_callback = queue;'))
  assert.ok(actual.includes('for (let __gea_loop_value_ = 0;'))
  assert.equal(runInNewContext(actual), runInNewContext(input))
  const captured = input.replace('try { return callback(value); }', 'try { calls.push(() => value); return callback(value); }')
  assert.ok(!transform(captured)?.includes('const __gea_loop_value = pending;'))
})

test('a length-guarded record keeps a call result separate from the incoming parameter', () => {
  const input = `
    'use strict';
    const calls = [];
    function collect(owner, kind) {
      calls.push(kind);
      return owner.active ? [owner] : [];
    }
    function enqueue(queue, owner) {
      calls.push(owner.active);
      owner = collect(owner, 'change');
      0 < owner.length && queue.push({ listeners: owner });
    }
    const original = { active: true };
    const queue = [];
    enqueue(queue, original);
    enqueue(queue, { active: false });
    JSON.stringify([calls, queue.length, queue[0].listeners[0] === original]);
  `
  const transformed = transform(input)
  assert.ok(transformed)
  assert.ok(transformed.includes("const __gea_loop_owner = collect(owner, 'change')"))
  assert.ok(transformed.includes('listeners: __gea_loop_owner'))
  assert.equal(runInNewContext(transformed), runInNewContext(input))
  const observed = input.replace('calls.push(owner.active);', 'const revisit = () => owner; calls.push(revisit().active);')
  assert.ok(!transform(observed)?.includes('const __gea_loop_owner = collect'))
})

test('a conditionally initialized callable preserves its missing arm and gets a separate result', () => {
  const input = `
    'use strict';
    const seen = [];
    function select(name, found) { seen.push(name); return found ? { name } : null }
    function use(value) { seen.push(value.name) }
    function dispatch(name, found) {
      selection: {
        if (name === 'input') var handler = select;
        if (handler && (handler = handler(name, found))) {
          use(handler);
          break selection;
        }
        seen.push('skipped');
      }
    }
    dispatch('body', false);
    dispatch('button', false);
    dispatch('input', false);
    dispatch('input', true);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /let handler = void 0/)
  assert.match(output, /if \(handler\) \{ const __gea_loop_handler = handler\(name, found\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace("seen.push('skipped');", 'seen.push(handler);'),
    input.replace('use(handler);', 'use(() => handler);'),
    input.replace('handler(name, found)', 'handler(name, arguments[1])')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /let handler = void 0/)
})

test('a final guarded scalar method uses a fresh snapshot after a previous local role', () => {
  const input = `
    'use strict';
    function select(node, direct) {
      var value = node.original;
      if (direct) return value;
      else (value = node.name), !value || value.toLowerCase();
    }
    const seen = [];
    const node = { original: 5, get name() { seen.push('name'); return 'INPUT' } };
    JSON.stringify([select(node, true), select(node, false), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_value = node.name/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const later = input.replace('!value || value.toLowerCase();', '!value || value.toLowerCase(); return value;')
  assert.doesNotMatch(transform(later) ?? later, /const __gea_loop_value/)
})

test('a discarded optional callback does not share the following record lifetime', () => {
  const input = `
    'use strict';
    const seen = [];
    function listen(name) { seen.push(name); return 42 }
    function dispatch(name) {
      selection: {
        if (name === 'skip') break selection;
        if (name === 'input') var handler = listen;
        handler && handler(name);
      }
      handler = { name };
      seen.push(handler.name);
    }
    dispatch('button');
    dispatch('input');
    dispatch('skip');
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_handler = void 0/)
  assert.match(output, /__gea_loop_handler && __gea_loop_handler\(name\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('handler = { name };', 'seen.push(handler); handler = { name };')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_handler = void 0/)
})

test('a late member snapshot preserves the parameter used by earlier stores', () => {
  const input = `
    'use strict';
    const seen = [];
    function copy(from, value) {
      const target = {};
      target.pending = value;
      value = from.dependencies;
      target.metadata = null === value ? null : { item: value.item };
      return target;
    }
    const from = { get dependencies() {
      seen.push('dependencies');
      return { get item() { seen.push('item'); return 3 } };
    } };
    JSON.stringify([copy(from, 'pending'), copy({ dependencies: null }, 4), seen]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_value = from\.dependencies/)
  assert.match(output, /target\.pending = value/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const escaping = input.replace('const target = {};', 'const target = { read: () => value };')
  assert.doesNotMatch(transform(escaping) ?? escaping, /let __gea_loop_value = from\.dependencies/)
})

test('a reset after a receiver call has a separate scalar lifetime', () => {
  const input = `
    function register(passive) {
      var callback = (value) => value + 1;
      const handler = callback.bind(null);
      callback = void 0;
      passive && (callback = true);
      return [handler(4), callback === void 0 ? false : callback];
    }
    JSON.stringify([register(false), register(true)]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_callback = void 0/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input
    .replace('const handler = callback.bind(null);', 'const read = () => callback; const handler = callback.bind(null);')
    .replace('handler(4),', 'handler(4), read(),')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_callback = void 0/)
})

test('enumerated value snapshots keep old and new payloads separate from prior string roles', () => {
  const input = `
    function update(oldProps, props, read) {
      var value = "old role", prior = "other role";
      read(value, prior);
      for (var key in oldProps)
        (value = oldProps[key]), !props.hasOwnProperty(key) && read(value, null);
      for (key in props)
        (value = props[key]), (prior = oldProps[key]),
        value === prior || (value == null && prior == null) || read(value, prior);
    }
    const seen = [];
    update({ get click() { seen.push('old'); return 3 }, get removed() { seen.push('removed'); return 'x' } },
      { get click() { seen.push('new'); return () => 4 } },
      (value, prior) => seen.push(typeof value === 'function' ? value() : value, prior));
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_value\w* = oldProps\[key\]/)
  assert.match(output, /const __gea_loop_value\w* = props\[key\]; const __gea_loop_prior\w* = oldProps\[key\]/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '["old role","other role","old","removed","x",null,"new","old",4,3]')
  const observed = input.replace('|| read(value, prior);', '|| read(value, prior); return value;')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_value/)
})

test('a protected transient call retains the separate iteration marker', () => {
  const input = `
    'use strict';
    const seen = [];
    function run(rows, event) {
      var previous = void 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i], listener = row.listener, instance = row.instance;
        if (previous !== instance) seen.push('changed');
        previous = listener;
        event.current = instance;
        try { previous(event); } catch (error) { seen.push(error.message); }
        event.current = null;
        previous = instance;
      }
      return previous;
    }
    const last = run([{instance: 'node', listener: (event) => {
      seen.push(event.current);
      throw Error('caught');
    }}], { set current(value) { seen.push(value); this.value = value; }, get current() { return this.value; } });
    JSON.stringify([last, seen]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_previous = listener/)
  assert.match(output, /try \{ __gea_loop_previous\(event\);/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '["node",["changed","node","node","caught",null]]')
  assert.equal(transform(input.replace('seen.push(error.message);', 'seen.push(previous);')), null)
  assert.equal(transform(input.replace('seen.push(error.message);', 'continue;')), null)
  assert.equal(transform(input.replace('var previous = void 0;', 'var previous = void 0; const inspect = () => previous;')), null)
})

test('a loop row and its nested collection occupy separate lifetimes', () => {
  const input = `
    'use strict';
    const seen = [];
    function run(rows) {
      for (let i = 0; i < rows.length; i++) {
        var row = rows[i], item = row.item;
        row = row.collection;
        for (let j = 0; j < row.length; j++) seen.push(item, row[j]);
      }
    }
    run([{ get item() { seen.push('item'); return 3; }, get collection() { seen.push('collection'); return [1,2]; } }]);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_row = row\.collection/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const escaped = input.replace('for (let j = 0', '(() => row[0])(); for (let j = 0')
  assert.equal(transform(escaped), null)
  const observed = input.replace('    }\n    run(', '      seen.push(row.length);\n    }\n    run(')
  assert.equal(transform(observed), null)
})

test('a terminal field lookup and a complete labeled flag switch keep their original inputs', () => {
  const input = `
    'use strict';
    const seen = [];
    function listener(instance, key) {
      var owner = instance.owner;
      if (owner === null) return null;
      var props = owner.props;
      owner = props[key];
      guard: switch (key) {
        case "tap":
        case "press":
          (props = !props.disabled) ||
            ((instance = instance.kind), (props = !("button" === instance || "link" === instance)));
          instance = !props;
          break guard;
        default: instance = false;
      }
      if (instance) return null;
      if (owner && typeof owner !== "function") throw Error(typeof owner);
      return owner;
    }
    const callback = () => 'tap';
    const instance = {
      get owner() { seen.push('owner'); return { props: { get tap() { seen.push('tap'); return callback; }, disabled: true } }; },
      get kind() { seen.push('kind'); return 'button'; }
    };
    JSON.stringify([listener(instance, 'tap'), seen]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_owner = props\[key\]/)
  assert.match(output, /__gea_loop_instance_ = instance\.kind/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '[null,["owner","tap","kind"]]')
  const fallthrough = transform(input.replace('default: instance = false;', 'default: instance = false; break; case "escaped":'))
  assert.doesNotMatch(fallthrough ?? '', /__gea_loop_instance_ = instance\.kind/)
  assert.equal(
    transform(input.replace('var owner = instance.owner;', 'var owner = instance.owner; const inspect = () => [owner, instance];')),
    null
  )
})

test('a field snapshot used by loop comparisons stays separate from the replacement record', () => {
  const input = `
    'use strict';
    const seen = [];
    const node = { kind: 1 };
    const bad = { get kind() { throw Error('unavailable'); } };
    function scan(owner, nodes) {
      var slot = { count: -1 };
      exit: {
        if (owner) {
          slot = owner.peer;
          try { slot.kind; }
          catch (error) { slot = null; break exit; }
          let found = 0;
          walk: for (const candidate of nodes) {
            if (candidate === slot) { found++; break walk; }
          }
          slot = { count: found };
        }
      }
      return slot;
    }
    JSON.stringify([scan({ get peer() { seen.push('get'); return node; } }, [{}, node]), scan({ peer: bad }, []), seen]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_slot = owner\.peer/)
  assert.match(output, /candidate === __gea_loop_slot/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '[{"count":1},null,["get"]]')
  const escaping = input.replace('slot = null; break exit;', 'break exit;')
  assert.equal(transform(escaping), null)
  assert.equal(transform(input.replace('break exit; }', 'break exit; } finally { slot.kind; }')), null)
})

test('a guarded peer initializer keeps a separate cell without moving either Get', () => {
  const input = `
    'use strict';
    const seen = [];
    const owner = { get peer() {
      seen.push('peer');
      return { get state() { seen.push('state'); return { count: 3 }; } };
    } };
    function select(first, fallback) {
      if (first) {
        var cursor = owner.peer;
        cursor = cursor !== null ? cursor.state : null;
      } else cursor = fallback.state;
      return cursor.count;
    }
    JSON.stringify([select(true, null), select(false, { state: { count: 7 } }), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /var cursor; const (__gea_loop_cursor\w*) = owner\.peer;\s*cursor = \1 !== null \? \1\.state : null/)
  assert.equal(runInNewContext(output), runInNewContext(input))

  const captured = input.replace('if (first) {', 'const capture = () => cursor; if (first) {')
  assert.doesNotMatch(transform(captured) ?? captured, /const __gea_loop_cursor/)
  const evalObserver = input.replace('return cursor.count;', 'return eval("cursor.count");')
  assert.doesNotMatch(transform(evalObserver) ?? evalObserver, /const __gea_loop_cursor/)
  const throwing = `
    'use strict';
    const peer = { label: 'original', get state() { throw Error('state'); } };
    function select(first) {
      try {
        if (first) {
          var cursor = ({ peer }).peer;
          cursor = cursor !== null ? cursor.state : null;
        } else cursor = null;
      } catch {
        return cursor.label;
      }
    }
    select(true);
  `
  assert.doesNotMatch(transform(throwing) ?? throwing, /const __gea_loop_cursor/)
  assert.equal(runInNewContext(transform(throwing) ?? throwing), 'original')
})

test('a terminal loop owns its unconditional per-iteration parameter overwrite', () => {
  const input = `
    'use strict';
    const seen = [];
    function focus(value) { seen.push('focus'); return value; }
    function commit(root, pending) {
      root = root.container;
      root = focus(root);
      if (root) { let node = root; seen.push(node.label); }
      for (let i = 0; i < 2; i++) {
        root = pending;
        seen.push(root.tag);
        pending = { tag: pending.tag + 1 };
      }
      seen.push('cleanup');
    }
    commit({ container: { label: 'native' } }, { tag: 7 });
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /let (__gea_loop_root\w*) = pending;\s*seen\.push\(\1\.tag\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const header = input.replace('i < 2', 'root && i < 2')
  assert.doesNotMatch(transform(header) ?? header, /let __gea_loop_root\w* = pending/)
  const later = input.replace("seen.push('cleanup');", 'seen.push(root.tag);')
  assert.doesNotMatch(transform(later) ?? later, /let __gea_loop_root\w* = pending/)
  const capture = input.replace('if (root)', 'const inspect = () => root; if (inspect())')
  assert.doesNotMatch(transform(capture) ?? capture, /let __gea_loop_root\w* = pending/)
})

test('a throw-only fallback does not reuse an ordinary parameter cell for the error payload', () => {
  const input = `
    'use strict';
    const seen = [];
    function display(value) { seen.push('display'); return value; }
    function describe(value) { seen.push('describe'); return String(value); }
    function run(owner, invalid) {
      if (invalid) {
        owner = display(owner.label) || 'unnamed';
        throw Error(describe(owner));
      }
      return owner.tag;
    }
    seen.push(run({tag: 3}, false));
    for (const label of ['example', '']) {
      try { run({tag: 3, label}, true); } catch (error) { seen.push(error.message); }
    }
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_owner = display/)
  assert.match(output, /describe\(__gea_loop_owner\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const captured = input.replace('if (invalid) {', 'const capture = () => owner; if (invalid) {')
  assert.doesNotMatch(transform(captured) ?? captured, /const __gea_loop_owner/)
  const observed = input.replace('throw Error(describe(owner));', 'throw Error(describe(owner.label));')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_owner/)
})

test('a terminal call result has a separate lifetime across intervening effects', () => {
  const input = `
    'use strict';
    const seen = [];
    function select(value) { seen.push('select'); return value.tag; }
    function flush() { seen.push('flush'); }
    function update(value, terminal) {
      if (terminal) {
        seen.push(value.tag);
        value = select(value);
        flush();
        return value;
      }
      return value.tag + 1;
    }
    seen.push(update({ tag: 4 }, true), update({ tag: 4 }, false));
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /const (__gea_loop_value\w*) = select\(value\);\s*flush\(\);\s*return \1/)
  assert.equal(runInNewContext(output), runInNewContext(input))

  const observed = input.replace('flush();', 'flush(value);')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_value/)
  const captured = input.replace('if (terminal)', 'const capture = () => value; if (terminal)')
  assert.doesNotMatch(transform(captured) ?? captured, /const __gea_loop_value/)
  const cleanup = input.replace(
    /        value = select\(value\);\s*flush\(\);\s*return value;/,
    '        try { value = select(value); flush(); return value; } finally { seen.push(value); }'
  )
  assert.doesNotMatch(transform(cleanup) ?? cleanup, /const __gea_loop_value/)
})

test('a terminal comma branch separates its integer input from a later call result', () => {
  const input = `
    'use strict';
    const seen = [];
    function make(value) { seen.push(value); return { value }; }
    function use(record) { seen.push(record.value + 10); }
    function select(value, branch) {
      return (branch
        ? (value &= -value, value = make(value), use(value))
        : seen.push(value),
        false);
    }
    select(12, true);
    select(12, false);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /value &= -value, (__gea_loop_value\w*) = make\(value\), use\(\1\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))

  const joined = input.replace('false);', 'seen.push(value));')
  assert.doesNotMatch(transform(joined) ?? joined, /__gea_loop_value/)
  const captured = input.replace('return (branch', 'const capture = () => value; return (branch')
  assert.doesNotMatch(transform(captured) ?? captured, /__gea_loop_value/)

  const plainStore = input.replace('value &= -value', 'value = value & -value')
  const rewritten = transform(plainStore) ?? plainStore
  assert.match(rewritten, /value = value & -value, (__gea_loop_value\w*) = make\(value\), use\(\1\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(plainStore))
})

test('a factory result can replace a parameter only in the branch that exits its loop', () => {
  const input = `
    'use strict';
    const seen = [];
    function make(value) { return { value: value }; }
    function consume(record) { seen.push(record.value); }
    function run(value, branch) {
      for (let i = 0; i < 2; i++) {
        if (branch) {
          value = make(value);
          consume(value);
          break;
        }
        seen.push(value);
      }
    }
    run(4, true);
    run(9, false);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /let (__gea_loop_value\w*) = make\(value\);\s*consume\(\1\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))

  const observed = input.replace('    }\n    run(4', '      seen.push(value);\n    }\n    run(4')
  assert.doesNotMatch(transform(observed) ?? observed, /__gea_loop_value/)
  const backedge = input.replace('break;', 'continue;')
  assert.doesNotMatch(transform(backedge) ?? backedge, /__gea_loop_value/)
})

test('a returning case keeps a field snapshot separate from a sibling reset', () => {
  const input = `
    function run(mode, owner) {
      switch (mode) {
        case 0:
          phase: { var value = owner.state; owner.report(value.cache); if (owner.stop) break phase; }
          return;
        case 1:
          value = owner.props;
          return value;
      }
    }
    const seen = [];
    const owner = {get state() { seen.push('get'); return {cache: 3}; }, report(item) { seen.push(item); }, props: 5};
    run(0, owner);
    seen.push(run(1, owner));
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /var value; const __gea_loop_value = owner.state/)
  assert.match(output, /report\(__gea_loop_value.cache\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const shared = input.replace('value = owner.props;', 'owner.report(value); value = owner.props;')
  assert.doesNotMatch(transform(shared) ?? shared, /const __gea_loop_value/)
})

test('a guarded enumerable snapshot separates a private callable from its earlier input', () => {
  const input = `
    'use strict';
    const seen = [];
    function collect(choice, rows, event) {
      seen.push(choice);
      const result = {};
      for (var key in rows)
        rows.hasOwnProperty(key) &&
          ((choice = rows[key]), (result[key] = choice ? choice(event) : event[key]));
      return result;
    }
    const rows = {
      get raw() { seen.push('raw'); return 0; },
      get derived() { seen.push('lookup'); return (event) => { seen.push('call'); return event.raw * 2; }; }
    };
    const event = { get raw() { seen.push('read'); return 42; } };
    JSON.stringify([collect('previous', rows, event), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_choice = rows\[key\]/)
  assert.match(output, /__gea_loop_choice \? __gea_loop_choice\(event\) : event\[key\]/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const observed of [
    input.replace("'use strict';", ''),
    input.replace('return result;', 'return [result, choice];'),
    input.replace('return result;', 'return [result, () => choice];'),
    input.replace('seen.push(choice);', 'seen.push(arguments[0]);'),
    input.replace('seen.push(choice);', 'const read = () => choice; seen.push(read());')
  ])
    assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_choice/)
})

test('a returning case separates a snapshot from condition-local comma overwrites', () => {
  const input = `
    function run(mode, owner) {
      switch (mode) {
        case 0:
          phase: {
            var value = owner.state;
            owner.report(value.element);
            owner.report(value.cache);
            if (value.dehydrated)
              if ((value = {element: 7}, owner.report(value), owner.stop)) break phase;
          }
          return;
        case 1:
          return owner.stop
            ? ((value = {element: 8}), value.element)
            : ((value = {element: 9}), value.element);
      }
    }
    const seen = [];
    for (const flag of [false, true]) {
      const owner = {
        get state() { seen.push('get'); return {element: 3, cache: 4, dehydrated: flag}; },
        report(item) { seen.push(item); },
        stop: flag
      };
      run(0, owner);
      seen.push(run(1, owner));
    }
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.ok(output.includes('const __gea_loop_value = owner.state'))
  for (const key of ['element', 'cache', 'dehydrated']) assert.ok(output.includes(`__gea_loop_value.${key}`))
  assert.ok(output.includes('value = {element: 7}, owner.report(value)'))
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observedAfter = input.replace('break phase;', 'break phase;\n            owner.report(value.element);')
  assert.ok(!(transform(observedAfter) ?? observedAfter).includes('const __gea_loop_value'))
  const observedElsewhere = input.replace('value = {element: 8}', 'value = {element: value.element}')
  assert.ok(!(transform(observedElsewhere) ?? observedElsewhere).includes('const __gea_loop_value'))
})

test('successive field reads use separate values through intervening calls', () => {
  const input = `
    function run(mode, owner) {
      var value;
      switch (mode) {
        case 0:
          phase: {
            value = owner.cache;
            report(value);
            value !== owner.previous && report('changed');
            value = owner.props;
          }
          return value;
      }
    }
    const seen = [];
    function report(value) { seen.push(value); }
    const owner = {get cache() { seen.push('get'); return 'new'; }, previous: 'old', props: 3};
    seen.push(run(0, owner));
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_value = owner.cache/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('report(value);', 'if (value) break phase; report(value);')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_value/)
})

test('a returning switch arm isolates a scalar alias before the original parameter is read again', () => {
  const input = `
    'use strict';
    const seen = [];
    function update(tag, props) {
      switch (tag) {
        case 'select':
          const value = props.selected;
          props = value;
          seen.push(!!props);
          return;
      }
      for (const key in props) seen.push(key);
    }
    update('select', {selected: 'text'});
    update('button', {label: 'press'});
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_props = value/)
  assert.match(output, /for \(const key in props\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const escapes = input.replace('seen.push(!!props);', 'if (props) break; seen.push(!!props);')
  assert.doesNotMatch(transform(escapes) ?? escapes, /let __gea_loop_props/)
})

test('a conditional parameter snapshot keeps its prior scalar role separate from member writes', () => {
  const input = `
    'use strict';
    const seen = [];
    const node = { flags: 1 };
    const holder = { get current() { seen.push('get'); return node; } };
    function run(reason, suspended) {
      if (suspended && reason === 2)
        (reason = holder.current), reason !== null && (reason.flags |= 4);
    }
    run(2, false);
    run(2, true);
    JSON.stringify([seen, node.flags]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_reason = holder.current/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('reason.flags |= 4);', 'reason.flags |= 4); return reason;')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_reason/)
})

test('a replaced subscript preserves its incoming key until the original Get completes', () => {
  const input = `
    'use strict';
    const seen = [];
    function select(row, index) {
      index = row[index];
      return index.name;
    }
    const row = { get 0() { seen.push('get'); return { name: 'selected' }; } };
    JSON.stringify([select(row, 0), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_index = row\[index\]/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const exposed = input.replace('index = row[index];', 'index = row[index]; const observe = () => index;')
  assert.equal(transform(exposed), null)
})

test('a loop counter can reuse a finished parameter without replacing its object carrier', () => {
  const input = `
    'use strict';
    const seen = [];
    function queue(root, values) {
      if (root.active) {
        for (root = 0; root < values.length; root++) seen.push(values[root]);
      }
    }
    queue({active: true}, ['a', 'b']);
    queue({active: false}, ['c']);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /for \(let __gea_loop_root = 0;/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('seen.push(values[root]);', 'seen.push(values[root]);\n        seen.push(root);')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_root/)
})

test('a loop member read keeps the adjacent cursor copy on its original cell', () => {
  const input = `
    let read, seen = [];
    const tail = { label: 'tail', get parent() { seen.push(read().label); return null; } };
    const root = { parent: tail };
    function walk(node) {
      read = () => node;
      for (var cursor = node.parent; cursor;) {
        node = cursor;
        cursor = node.parent;
      }
    }
    walk(root);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /node = cursor;\s*cursor = cursor.parent;/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const interrupted = input.replace('cursor = node.parent;', 'node = root; cursor = node.parent;')
  assert.doesNotMatch(transform(interrupted) ?? interrupted, /cursor = cursor.parent;/)
})

test('switch arms retain a shared save and restore cell while isolating unrelated reuses', () => {
  const input = `
    let active = { name: 'root' }, hidden = false;
    function run(tag, guard, payload) {
      switch (tag) {
        case 0:
          var saved = active;
          active = null;
          if (guard) run(1, false, payload);
          active = saved;
          break;
        case 1:
          saved = active;
          active = payload;
          active = saved;
          break;
        case 2:
          guard || ((saved = payload.item), saved.log.push('object'));
          break;
        case 3:
          hidden = (saved = hidden) || guard;
          payload.log.push(hidden);
          hidden = saved;
          break;
      }
    }
    const log = [];
    run(0, true, { name: 'child' });
    run(2, false, { item: { log } });
    run(3, true, { log });
    JSON.stringify([active.name, hidden, log]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_saved;/)
  assert.match(output, /let __gea_loop_saved_;/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const priorRead = input.replace(
    'saved = active;\n          active = payload;',
    'payload.log.push(saved);\n          saved = active;\n          active = payload;'
  )
  assert.ok(!transform(priorRead)?.includes('let __gea_loop_saved;'))
})

test('a labeled update keeps payload and callback writes separate from a loop lane', () => {
  const input = `
    function run(rows, props) {
      const seen = [];
      let step = 0, state = {};
      do {
        var lane = rows[step].lane & 15;
        if (lane === 0) {
          update: {
            const row = rows[step];
            lane = props;
            switch (row.tag) {
              case 1:
                state = row.payload(state, lane);
                break update;
              case 0:
                lane = typeof row.payload === 'function' ? row.payload(state, lane) : row.payload;
                if (lane === null || lane === undefined) break update;
                state = Object.assign({}, state, lane);
                break update;
            }
          }
          lane = rows[step].callback;
          lane !== null && seen.push(lane());
        } else seen.push(lane);
        step++;
      } while (step < rows.length);
      return [state, seen];
    }
    JSON.stringify(run([
      {lane: 0, tag: 1, payload: (_, props) => props, callback: null},
      {lane: 0, tag: 0, payload: (_, props) => ({ second: props.first + 1 }), callback: () => 6},
      {lane: 0, tag: 0, payload: undefined, callback: null},
      {lane: 3}
    ], { first: 2 }));
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_lane = props/)
  assert.match(output, /const __gea_loop_lane_ = typeof row\.payload/)
  assert.match(output, /row\.payload\(state, __gea_loop_lane\) : row\.payload/)
  assert.match(output, /Object\.assign\(\{\}, state, __gea_loop_lane_\)/)
  assert.match(output, /else seen\.push\(lane\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const carried = input.replace('lane = rows[step].callback;', 'seen.push(lane); lane = rows[step].callback;')
  assert.doesNotMatch(transform(carried) ?? carried, /let __gea_loop_lane = props/)
  const captured = input.replace('lane = props;', 'lane = props; seen.push(() => lane);')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_lane = props/)
  const overwritten = input.replace('Object.assign({}, state, lane)', 'Object.assign({}, (lane = { changed: 1 }), lane)')
  const preserved = transform(overwritten) ?? overwritten
  assert.doesNotMatch(preserved, /const __gea_loop_lane_/)
  assert.equal(runInNewContext(preserved), runInNewContext(overwritten))
})

test('a chained null reset preserves the surrounding block and assignment order', () => {
  const input = `
    function walk(enter) {
      const observed = [];
      var current = { old: 1 }, first = 2, last = 3;
      observed.push(current.old);
      if (enter) {
        current = first = last = null;
        observed.push(current, first, last);
        current = { next: null };
        current = current.next = { next: null, stamp: 4 };
        observed.push(current.stamp);
      }
      return observed;
    }
    JSON.stringify([walk(true), walk(false)]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_current = first = last = null/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const carried = input.replace('return observed;', 'observed.push(current); return observed;')
  assert.doesNotMatch(transform(carried) ?? carried, /let __gea_loop_current/)
  const captured = input.replace('observed.push(current.old);', 'observed.push(() => current);')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_current/)
})

test('a guarded callback snapshot does not inherit the lane number in a sibling loop arm', () => {
  const input = `
    function collect(rows) {
      const callbacks = [], skipped = [];
      let index = 0;
      do {
        var lane = rows[index].lane & 15;
        if (lane === 0) {
          lane = rows[index].callback;
          lane !== null && callbacks.push(lane());
        } else skipped.push(lane);
        ++index;
      } while (index < rows.length);
      return [callbacks, skipped];
    }
    JSON.stringify(collect([{lane: 0, callback: () => 6}, {lane: 3}, {lane: 0, callback: null}]));
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_lane = rows\[index\]\.callback/)
  assert.match(output, /skipped\.push\(lane\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const carried = input.replace('++index;', 'if (lane === false) break; ++index;')
  assert.doesNotMatch(transform(carried) ?? carried, /let __gea_loop_lane/)
})

test('a loop arm keeps a record allocation separate from its earlier flag and later cursor', () => {
  const input = `
    function collect(queue) {
      var pending = queue.head, head = null, tail = null;
      do {
        var skip = pending.value !== 2;
        if (!skip) pending.value += 10;
        else
          (skip = {value: pending.value, next: null}),
          tail === null ? (head = tail = skip) : (tail = tail.next = skip);
        pending = pending.next;
        if (pending === null)
          if (((pending = queue.pending), pending === null)) break;
          else
            (skip = pending), (pending = skip.next), (skip.next = null), (queue.pending = null);
      } while (true);
      return head;
    }
    JSON.stringify(collect({head: {value: 1, next: null}, pending: {value: 2, next: {value: 0, next: null}}}));
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /__gea_loop_skip\w* = \{value: pending.value/)
  assert.match(output, /__gea_loop_skip\w* = pending/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const carried = input.replace('pending = pending.next;', 'if (skip && skip.value < 0) break; pending = pending.next;')
  assert.doesNotMatch(transform(carried) ?? carried, /__gea_loop_skip\w* = \{value: pending.value/)
})

test('a nested terminal loop uses its own cursor when outer backedge reads are reset', () => {
  const input = `
    function walk(node, root, inspect) {
      const seen = [];
      for (; node !== null; ) {
        if (inspect) {
          var cursor = 7;
          seen.push(cursor);
        }
        cursor = node.child;
        if (cursor !== null) node = cursor;
        else
          children: for (; node !== null; ) {
            cursor = node;
            seen.push(cursor.label);
            if (cursor === root) { node = null; break children; }
            if (cursor.sibling !== null) { node = cursor.sibling; break children; }
            node = cursor.parent;
          }
      }
      return seen;
    }
    const root = {label: "root", sibling: null, parent: null};
    const second = {label: "second", child: null, sibling: null, parent: root};
    root.child = {label: "first", child: null, sibling: second, parent: root};
    JSON.stringify([walk(root, root, true), walk(root, root, false)]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_cursor = node/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const carried = input.replace('if (inspect) {', 'if (cursor || inspect) {')
  assert.doesNotMatch(transform(carried) ?? carried, /let __gea_loop_cursor/)
  const captured = input.replace('seen.push(cursor);', 'seen.push(() => cursor);')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_cursor/)
})

test('a terminal finally gives a callable parameter an independent queue cursor', () => {
  const input = `
    const seen = [];
    let queue;
    function finish(fn, first) {
      try { return fn(first); }
      finally {
        if ((seen.push("cleanup"), first && ((fn = queue), (queue = null), seen.push("reset"), fn)))
          for (let i = 0; i < fn.length; i++) seen.push(fn[i]);
      }
    }
    queue = ["a", "b"];
    seen.push(finish((value) => { seen.push(value); return 42; }, "normal"));
    queue = ["c"];
    try { finish(() => { seen.push("body"); throw Error("original"); }, "throw"); }
    catch (error) { seen.push(error.message); }
    finish((value) => seen.push(value), false);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_fn/)
  assert.match(output, /return fn\(first\)/)
  assert.match(output, /__gea_loop_fn\.length/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const captured = input.replace('try { return fn(first); }', 'try { seen.push(() => fn); return fn(first); }')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_fn/)
  const mappedArguments = input.replace('seen.push("reset")', 'seen.push(arguments[0])')
  assert.doesNotMatch(transform(mappedArguments) ?? mappedArguments, /let __gea_loop_fn/)
})

test('a guarded call keeps its selected callable separate from an earlier object', () => {
  const input = `
    'use strict';
    const seen = [];
    function run(active, fiber, queue) {
      var previous = fiber.alternate;
      if (active && (previous === null || previous.lanes === 0) &&
          ((previous = queue.reducer), previous !== null))
        try { previous(); }
        catch (error) { seen.push(error.message); }
        finally { seen.push('finally'); }
    }
    const fiber = { alternate: { get lanes() { seen.push('lanes'); return 0; } } };
    const queue = { get reducer() { seen.push('load'); return () => { throw Error('reducer'); }; } };
    run(false, fiber, queue);
    run(true, fiber, queue);
    run(true, fiber, { reducer: null });
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_previous\w* = queue.reducer/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('seen.push(error.message)', 'seen.push(previous, error.message)')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_previous\w* = queue.reducer/)
})

test('a null-initialized array collection leaves its preceding object traversal intact', () => {
  const input = `
    'use strict';
    const seen = [];
    function collect(first, fail) {
      try {
        for (var host, cursor = first; cursor !== null; cursor = cursor.parent) {
          if (cursor.value > 0) { host = cursor; break; }
        }
        cursor = null;
        for (var item = first; item !== null; item = item.parent) {
          if (item.value > 0) {
            const value = item.value;
            null === cursor ? (cursor = [value]) : cursor.push(value);
            if (fail) throw value;
          }
        }
        const result = cursor;
        seen.push([host && host.value, result]);
      } catch (error) { seen.push(['error', error]); }
    }
    const nodes = { value: 1, parent: { value: 2, parent: null } };
    collect(nodes, false); collect(nodes, true); collect(null, false);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_cursor\w* = null/)
  assert.match(output, /__gea_loop_cursor\w*\.push\(value\)/)
  assert.match(output, /const result = __gea_loop_cursor\w*/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace("seen.push(['error', error]);", "seen.push(['error', error, cursor]);")
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_cursor\w* = null/)
})

test('a late for-loop call starts a separate local lifetime', () => {
  const input = `
    'use strict';
    const seen = [];
    function collect(node) { seen.push(node.index); return new Map([[node.index, node]]); }
    function run(start, count) {
      for (var old = start, idx = 0; old && idx < count; idx++) {
        seen.push(old.key);
        if (old.index > idx) break;
        old = old.sibling;
      }
      if (!old) return;
      for (old = collect(old); idx < count; idx++) old.delete(idx);
      seen.push(old.size);
    }
    const value = { index: 1, key: 'first', sibling: null };
    run(value, 0); run(value, 2);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_old\w* = collect\(old\); for \(;/)
  assert.match(output, /seen.push\(__gea_loop_old\w*\.size\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const changed of [
    input.replace('if (!old) return;', 'const saved = () => old; if (!old) return;'),
    input.replace('seen.push(old.size);', 'old = new Map(); seen.push(old.size);')
  ])
    assert.doesNotMatch(transform(changed) ?? changed, /const __gea_loop_old\w* = collect/)
})

test('a terminal switch branch separates a saved member from its verdict and fallback', () => {
  const input = `
    'use strict';
    const seen = [];
    const stack = { get current() { seen.push('root'); return 'fallback'; } };
    const owner = { get nodeValue() { seen.push('value'); return 'label'; } };
    const holder = { tag: 6, get state() { seen.push('state'); return owner; } };
    const key = { toString() { seen.push('key'); return 'stored'; } };
    const make = (old) => { seen.push(old); return {}; };
    function finish(current, held, hydrate) {
      switch (held.tag) {
        case 6:
          if (!current) {
            current = stack.current;
            if (hydrate) {
              current = held.state;
              current[key] = held;
              current = current.nodeValue === 'label' ? !0 : !1;
              current || seen.push('mismatch');
            } else (current = make(current)), (current[key] = held), (held.fallback = current);
          }
          return null;
      }
    }
    finish(null, holder, true);
    finish(null, holder, false);
    JSON.stringify([seen, owner.stored === holder, holder.fallback.stored === holder]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_current\w* = held.state/)
  assert.match(rewritten, /const __gea_loop_current\w* = __gea_loop_current\w*\.nodeValue/)
  assert.match(rewritten, /else \{ const __gea_loop_current\w* = make\(__gea_loop_current\w*\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const observed = input.replace('(held.fallback = current);', '(held.fallback = current); seen.push(current);')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_current\w* = held.state/)
  const captured = input.replace('current[key] = held;', 'const save = () => current; current[key] = held;')
  assert.doesNotMatch(transform(captured) ?? captured, /const __gea_loop_current\w* = held.state/)
})

test('a direct call result keeps a forwarding parameter separate after an unrelated clear', () => {
  const input = `
    'use strict';
    const seen = [];
    let saved = 17;
    function find(target) {
      seen.push(target, saved);
      if (target === '') return null;
      if (target === 'throw') throw target;
      return { value: target };
    }
    function forward(target) {
      saved = null;
      target = find(target);
      if (null !== target) saved = target.value;
      return saved;
    }
    const results = [forward('value'), forward('')];
    try { forward('throw'); } catch (error) { results.push(error, saved); }
    JSON.stringify([results, seen]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_target\w* = find\(target\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const captured = input.replace('saved = null;', 'const peek = () => target; saved = null;')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_target\w* = find/)
  const namedByAssignment = input.replace('return saved;', 'target = () => 1; return target.name;')
  assert.doesNotMatch(transform(namedByAssignment) ?? namedByAssignment, /let __gea_loop_target\w* = find/)
  const alone = "'use strict'; function walk(node) { node = find(node); if (node !== null) use(node); }"
  assert.match(transform(alone) ?? alone, /let __gea_loop_node\w* = find\(node\)/)
})

test('a direct call result starts a separate parameter lifetime before the first field read', () => {
  const input = `
    'use strict';
    const seen = [];
    function initialize(value) {
      seen.push(value);
      if (value === 'throw') throw value;
      return typeof value === 'object' ? value : { queue: { count: value } };
    }
    const dispatch = {
      use(value) {
        value = initialize(value);
        const queue = value.queue, count = queue.count;
        return [count, value];
      }
    };
    const original = { queue: { count: 7 } };
    const report = [dispatch.use(0)[0], dispatch.use(original)[1] === original];
    try { dispatch.use('throw'); } catch (error) { report.push(error); }
    JSON.stringify([report, seen]);
  `
  const rewritten = transform(input) ?? input
  assert.match(rewritten, /let (__gea_loop_value\w*) = initialize\(value\);\s*const queue = \1\.queue/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const suffix of ['eval("value");', 'void arguments[0];', 'const capture = () => value;', 'value = () => 1;']) {
    const observed = input.replace('return [count, value];', `${suffix} return [count, value];`)
    assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_value\w* = initialize/)
  }
})

test('a guarded call result cannot widen a parameter already stored in an ordinary payload', () => {
  const input = `
    'use strict';
    const seen = [];
    function enqueue(root, update, lane) {
      seen.push(update.payload.element, lane);
      if (lane === 2) throw 'interrupted';
      return lane === 0 ? null : root;
    }
    function submit(root, lane, element) {
      const update = { payload: null };
      update.payload = { element: element };
      element = enqueue(root, update, lane);
      null !== element && seen.push(element.count);
    }
    submit({ count: 7 }, 1, 'button');
    submit({ count: 7 }, 0, null);
    try { submit({ count: 7 }, 2, 'throw'); } catch (error) { seen.push(error); }
    JSON.stringify(seen);
  `
  const rewritten = transform(input) ?? input
  assert.match(rewritten, /payload = \{ element: element \};\s*let (__gea_loop_element\w*) = enqueue\(root, update, lane\);\s*null !== \1/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const capture = input.replace('const update =', 'const capture = () => element; const update =')
  assert.doesNotMatch(transform(capture) ?? capture, /let __gea_loop_element\w* = enqueue/)
  const evaluable = input.replace('const update =', 'eval("element"); const update =')
  assert.doesNotMatch(transform(evaluable) ?? evaluable, /let __gea_loop_element\w* = enqueue/)
  const withoutPayload = input.replace('element: element', 'element: null')
  assert.doesNotMatch(transform(withoutPayload) ?? withoutPayload, /let __gea_loop_element\w* = enqueue/)
})

test('a guarded switch separates the incoming parameter, its cursor and its terminal continuation', () => {
  const input = `
    'use strict';
    const seen = [];
    const cursor = { tag: 'cursor' };
    function run(lanes, reason) {
      seen.push(lanes + 1);
      outer: do {
        try {
          if (cursor !== null) {
            lanes = cursor;
            inner: switch (reason) {
              case 0:
                seen.push(lanes.tag);
                break inner;
              case 1:
                if (seen.length === 2) { seen.push(lanes.tag); break; }
                lanes = function () { seen.push('callback'); };
                seen.push(lanes.name);
                lanes();
                break outer;
              default:
                throw lanes.tag;
            }
          }
          break;
        } catch (error) { seen.push(error); break; }
      } while (true);
    }
    run(1, 0); run(2, 1); run(3, 2);
    JSON.stringify(seen);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_lanes\w* = cursor/)
  assert.match(rewritten, /\{ let lanes = function/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const changed of [
    input.replace('seen.push(error);', 'seen.push(error, lanes);'),
    input.replace('break; }\n      } while', 'break; } finally { seen.push(lanes); }\n      } while'),
    input.replace('seen.push(lanes + 1);', 'seen.push(lanes + 1); const get = () => lanes;'),
    input.replace('break outer;', ''),
    input.replace('try {', 'seen.push(lanes); try {')
  ])
    assert.doesNotMatch(transform(changed) ?? changed, /let __gea_loop_lanes\w* = cursor/)
})

test('a guarded comma sequence keeps the receiver of its second store in the earlier lifetime', () => {
  const input = `
    const trace = [];
    function select(holder, enabled) {
      var value = !1;
      if (enabled)
        if (enabled && ((value = holder.node), (value = (9 === value.tag ? value : value.owner).marker), value)) {
          trace.push('present');
        }
    }
    const marker = { get marker() { trace.push('read'); return true; } };
    const owner = {node: {tag: 1, owner: marker}};
    const direct = {node: {tag: 9, get marker() { trace.push('direct'); return false; }}};
    select(owner, false);
    select(owner, true);
    select(direct, true);
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_value_ = \(9 === __gea_loop_value.tag \? __gea_loop_value : __gea_loop_value.owner\).marker/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const captured = input.replace('var value = !1;', 'var value = !1; const peek = () => value;')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_value/)
})

test('a returning switch arm keeps its native receiver fallback separate from other paths', () => {
  const input = `
    'use strict';
    const trace = [];
    function select(root, mode) {
      switch (mode) {
        case "owner":
          trace.push(root.name);
          root = root.owner || root;
          return root.name;
        case "other":
          return root.name;
      }
      return root.name + ':outside';
    }
    const present = {name: 'node', get owner() { trace.push('get'); return {name: 'owner'}; }};
    const missing = {name: 'node', owner: null};
    JSON.stringify([select(present, 'owner'), select(present, 'other'), select(present, 0), select(missing, 'owner'), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_root = root.owner \|\| root/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const fallingThrough = input.replace('return root.name;', 'break;')
  assert.doesNotMatch(transform(fallingThrough) ?? fallingThrough, /let __gea_loop_root/)
  const finalizer = input
    .replace('switch (mode) {', 'try { switch (mode) {')
    .replace("return root.name + ':outside';", "} finally { trace.push(root.name); } return root.name + ':outside';")
  assert.doesNotMatch(transform(finalizer) ?? finalizer, /let __gea_loop_root/)
})

test('exhaustive conditional stores and returning call sequences separate an incoming object from its derived value', () => {
  const input = `
    'use strict';
    const trace = [];
    function code(event) {
      var fallback = event.keyCode;
      'charCode' in event
        ? ((event = event.charCode), 0 === event && 13 === fallback && (event = 13))
        : (event = fallback);
      10 === event && (event = 13);
      return 32 <= event || 13 === event ? event : 0;
    }
    function key(event) {
      return event.type === 'keypress'
        ? ((event = code(event)), event === 13 ? 'Enter' : String.fromCharCode(event))
        : event.type;
    }
    const enter = {type: 'keypress', keyCode: 13, get charCode() { trace.push('enter'); return 0; }};
    const letter = {type: 'keypress', get keyCode() { trace.push('letter'); return 97; }};
    const failure = {type: 'keypress', keyCode: 0, get charCode() { throw Error('code'); }};
    let thrown;
    try { key(failure); } catch (error) { thrown = error.message; }
    JSON.stringify([key(enter), key(letter), key({type: 'mousedown'}), thrown, trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_event;\s*'charCode' in event/)
  assert.match(rewritten, /__gea_loop_event = event\.charCode/)
  assert.match(rewritten, /let __gea_loop_event_;\s*return event\.type/)
  assert.match(rewritten, /__gea_loop_event_ = code\(event\)/)
  assert.match(rewritten, /String\.fromCharCode\(__gea_loop_event_\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const open = input
    .replace('var fallback = event.keyCode;', 'var fallback = event.keyCode; trace.push(() => event);')
    .replace("return event.type === 'keypress'", "trace.push(() => event); return event.type === 'keypress'")
  assert.doesNotMatch(transform(open) ?? open, /let __gea_loop_event/)
  const missingArm = input.replace(': (event = fallback);', ': trace.push(event);')
  assert.doesNotMatch(transform(missingArm) ?? missingArm, /let __gea_loop_event;\s*'charCode' in event/)
  const argumentsAlias = input.replace('var fallback = event.keyCode;', 'var fallback = arguments[0].keyCode;')
  assert.doesNotMatch(transform(argumentsAlias) ?? argumentsAlias, /let __gea_loop_event;\s*'charCode' in event/)
})

test('a guarded initializer keeps its source relay separate from the published local', () => {
  const input = `
    const trace = [];
    function select(input) {
      var value = (value = input.current) ? project(value) : null;
      return value;
    }
    function project(value) { trace.push('project'); return value.id; }
    const input = { get current() { trace.push('get'); return {id: 4}; } };
    const empty = { get current() { trace.push('empty'); return null; } };
    const failure = { get current() { throw Error('current'); } };
    let thrown;
    try { select(failure); } catch (error) { thrown = error.message; }
    JSON.stringify([select(input), select(empty), thrown, trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_value = input.current;\s*var value = \(__gea_loop_value\) \? project\(__gea_loop_value\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const observer = input
    .replace('var value =', 'var observe = () => value; var value =')
    .replace('return value;', 'return [value, observe];')
  assert.doesNotMatch(transform(observer) ?? observer, /const __gea_loop_value/)
  const caught = input.replace(
    'var value = (value = input.current) ? project(value) : null;',
    'try { var value = (value = input.current) ? project(value) : null; } catch { return value; }'
  )
  assert.doesNotMatch(transform(caught) ?? caught, /const __gea_loop_value/)
})

test('a lazy terminal case gives a local member fallback its own lifetime', () => {
  const input = `
    const trace = [];
    function choose(input, mode, found) {
      var root = input.start;
      switch (mode) {
        case "style":
          if (root) {
            found || ((root = root.owner || root), trace.push(root.id), found = root.id);
            return found;
          }
          return null;
        case "script": return root.id;
        default: return null;
      }
    }
    const owner = {id: 'owner'};
    const good = {start: {id: 'start', get owner() { trace.push('get'); return owner; }}};
    const empty = {start: {id: 'same', get owner() { trace.push('empty'); return null; }}};
    const failure = {start: { get owner() { throw Error('owner'); } }};
    let thrown;
    try { choose(failure, 'style', false); } catch (error) { thrown = error.message; }
    JSON.stringify([choose(good, 'style', true), choose(good, 'style', false), choose(empty, 'style', false), choose(good, 'script', false), thrown, trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_root;\s*found \|\| \(\(__gea_loop_root = root.owner \|\| root\)/)
  assert.match(rewritten, /trace.push\(__gea_loop_root.id\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const readAfter = input.replace('return found;', 'return [found, root];')
  assert.doesNotMatch(transform(readAfter) ?? readAfter, /let __gea_loop_root/)
  const captured = input.replace('var root = input.start;', 'var root = input.start; trace.push(() => root.id);')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_root/)
  const caught = input.replace(
    'found || ((root = root.owner || root), trace.push(root.id), found = root.id);',
    'try { found || ((root = root.owner || root), trace.push(root.id), found = root.id); } catch { return root; }'
  )
  assert.doesNotMatch(transform(caught) ?? caught, /let __gea_loop_root/)
})

test('a member call consumes the original formal before publishing its replacement', () => {
  const input = `
    'use strict';
    const trace = [];
    const source = {get create() { trace.push('lookup'); return function (value) {
      if (value === -1) throw Error('argument');
      trace.push(value);
      return () => value + 1;
    }; }};
    function run(value) {
      value = source.create(value);
      return value();
    }
    let failure;
    try { run(-1); } catch (error) { failure = error.message; }
    JSON.stringify([run(4), failure, trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = source\.create\(value\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const exposed = input.replace('return value();', 'return [value(), arguments[0]];')
  assert.doesNotMatch(transform(exposed) ?? exposed, /let __gea_loop_value/)
})

test('a short-circuit assignment and its joined overwrite keep each temporary value separate', () => {
  const input = `
    const trace = [];
    function inspect(input, failure) {
      var value = {tag: 'old'};
      scope: {
        value = ((value = input.member) && value.view) || {selection: null};
        var selection = value.selection;
        if (selection) {
          value = selection.anchor;
          try { if (failure) throw Error('after overwrite'); }
          catch (error) { trace.push(value.tag); break scope; }
        } else value = {tag: 'fallback'};
      }
      return value.tag;
    }
    const anchor = {tag: 'anchor'};
    const input = {get member() { trace.push('member'); return {get view() { trace.push('view'); return {selection: {anchor}}; }}; }};
    JSON.stringify([inspect(input, false), inspect(input, true), inspect({member: null}, false), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_value = input.member; const __gea_loop_value_ =/)
  assert.match(rewritten, /__gea_loop_value_\.selection/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const handler = input
    .replace('scope: {', 'scope: try {')
    .replace('return value.tag;', 'catch (error) { trace.push(value.tag); } return value.tag;')
  const closure = input.replace('scope: {', 'const see = () => value.tag; scope: {')
  const noOverwrite = input.replace("} else value = {tag: 'fallback'};", '}')
  const observesInStore = input.replace('value = selection.anchor;', 'value = selection.anchor || value;')
  for (const other of [handler, closure, noOverwrite, observesInStore])
    assert.doesNotMatch(transform(other) ?? other, /const __gea_loop_value/)
})

test('a leading chained guard splits the cursor used by its call from the later store', () => {
  const input = `
    const trace = [];
    function read(input) { trace.push(input); if (input === 4) throw Error('read'); return input; }
    function project(input) { trace.push(input * 10); return {firstChild: input}; }
    function inspect(input) {
      var cursor, matched;
      try {
        if ((matched = cursor = read(input))) {
          cursor = project(cursor);
          trace.push(cursor.firstChild);
        }
      } catch (error) { trace.push(error.message); }
      cursor = { children: 8 };
      return [matched, cursor.children];
    }
    JSON.stringify([inspect(2), inspect(0), inspect(4), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_cursor = \(read\(input\)\); if \(matched = __gea_loop_cursor\)/)
  assert.match(rewritten, /project\(__gea_loop_cursor\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const inCase = input
    .replace('      try {', '      switch (2) { case 2: try {')
    .replace('return [matched, cursor.children];', 'return [matched, cursor.children]; }')
  const rewrittenCase = transform(inCase)
  assert.ok(rewrittenCase)
  assert.match(rewrittenCase, /project\(__gea_loop_cursor\)/)
  assert.equal(runInNewContext(rewrittenCase), runInNewContext(inCase))
  for (const observing of [
    input.replace('trace.push(cursor.firstChild);', 'trace.push(() => cursor.firstChild);'),
    input.replace('cursor = { children: 8 };', 'trace.push(cursor); cursor = { children: 8 };'),
    input.replace('trace.push(error.message);', 'trace.push(error.message, cursor);')
  ]) {
    assert.doesNotMatch(transform(observing) ?? observing, /if \(matched = __gea_loop_cursor\)/)
  }
})

test('exhaustive nested switch factories start a separate stored-value lifetime', () => {
  const input = `
    const trace = [];
    const key = "stored";
    function allocate(label) { trace.push(label); return {label}; }
    function choose(mode, kind) {
      var value = {label: "initial"};
      if (mode === "early") return value.label;
      value = mode;
      switch (value) {
        case 1:
          value = allocate("first");
          break;
        default:
          switch (kind) {
            case 2:
              value = allocate("second");
              break;
            default:
              value = allocate("fallback");
          }
      }
      value[key] = value.label;
      return value[key];
    }
    JSON.stringify([choose("early", 0), choose(1, 0), choose(0, 2), choose(0, 0), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value; switch \(value\)/)
  assert.match(rewritten, /__gea_loop_value\[key\] = __gea_loop_value.label/)
  assert.equal(runInNewContext(rewritten), '["initial","first","second","fallback",["first","second","fallback"]]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const unsafe of [
    input.replace('default:\n              value = allocate("fallback");', 'case 3:\n              value = allocate("fallback");'),
    input.replace('value = allocate("second");', 'value.label;'),
    input.replace('value = allocate("second");', 'value = allocate(value.label);'),
    input.replace('value = mode;', 'value = mode; const observe = () => value;'),
    input.replace('switch (value) {', '{ switch (value) {').replace('return value[key];', '} return value[key];')
  ])
    assert.doesNotMatch(transform(unsafe) ?? '', /let __gea_loop_value; switch/)
})

test('a nested cursor in a returning loop arm has its own lifetime', () => {
  const input = `
    "use strict";
    const trace = [];
    function boundary(node) {
      trace.push(node.label);
      return { result: node.label };
    }
    function advance() { return null; }
    function walk(node, match) {
      for (let parent = node.parent; parent; ) {
        if (match) {
          if (node.label)
            for (node = boundary(node); node !== null; ) {
              if (node.result) return node.result;
              node = advance(node);
            }
          return "fallthrough";
        }
        node = parent;
        parent = node.parent;
      }
      return "end";
    }
    const parent = { get parent() { trace.push("parent step"); return null; } };
    const leaf = { label: "leaf", parent };
    JSON.stringify([walk(leaf, true), walk(leaf, false), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(let __gea_loop_node = boundary\(node\); __gea_loop_node !== null;/)
  assert.match(rewritten, /node = parent;\s*parent = parent.parent/)
  assert.equal(runInNewContext(rewritten), '["leaf","end",["leaf","parent step"]]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const unsafe of [
    input.replace('return "fallthrough";', 'return node;'),
    input.replace('return "fallthrough";', 'continue;'),
    input.replace('if (match) {', 'if (match) { const observer = () => node;'),
    input.replace('"use strict";', '')
  ])
    assert.doesNotMatch(transform(unsafe) ?? '', /for \(let __gea_loop_node = boundary/)
})

test('a conditionally reset loop counter separates from an earlier array element', () => {
  const input = `
    function inspect(items, active) {
      let total = 0;
      try {
        for (let i=0; i<items.length; i++) {
          var item = items[i];
          total += item.value;
        }
      } finally { total += 1; }
      if (active)
        for (item = 0; item < items.length; item++) total += item;
      return total;
    }
    JSON.stringify([inspect([{value:5},{value:7}], true), inspect([{value:5}], false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /var item = items\[i\]/)
  assert.match(rewritten, /for \(let __gea_loop_item = 0; __gea_loop_item < items\.length; __gea_loop_item\+\+\)/)
  assert.equal(runInNewContext(rewritten), '[14,6]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const observed = input.replace('return total;', 'return [total, typeof item];')
  const captured = input.replace('total += item;', 'total += (() => item)();')
  for (const unsafe of [observed, captured]) {
    assert.doesNotMatch(transform(unsafe) ?? '', /let __gea_loop_item = 0/)
  }
})

test('a conditionally reset loop cursor can keep a separate snapshot from earlier and later uses', () => {
  const input = `
    function inspect(items, active) {
      var value = { start: 5, end: 7 };
      let total = value.start;
      for (const root of items) {
        if (active && ((value = root.deletions), null !== value))
          for (let i = 0; i < value.length; i++) total += value[i];
        if (root.alternate) {
          if (((value = root.alternate), value.label)) total += value.label;
        } else {
          value = root.child;
          if (value) total += value.label;
        }
      }
      return total;
    }
    let reads = 0;
    const root = {get deletions(){reads++;return [1,2]}, alternate: {label: 3}};
    const other = {get deletions(){reads++;return null}, child: {label: 4}};
    JSON.stringify([inspect([root,other], true), inspect([root], false), reads])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_value = root\.deletions; if \(__gea_loop_value !== null\)/)
  assert.match(rewritten, /i < __gea_loop_value\.length/)
  assert.match(rewritten, /value = root\.alternate/)
  assert.equal(runInNewContext(rewritten), '[15,8,2]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const handedOff = input
    .replace('function inspect(items, active) {', '"use strict"; function inspect(root, items, active) { root = root.container;')
    .replace('for (const root of items)', 'for (root of items)')
    .replaceAll('inspect([', 'inspect({container: {}}, [')
  const composed = transform(handedOff)
  assert.ok(composed)
  assert.match(composed, /let __gea_loop_root = root\.container/)
  assert.match(composed, /const __gea_loop_value = __gea_loop_root\.deletions/)
  assert.equal(runInNewContext(composed), runInNewContext(handedOff))
  const withTail = handedOff.replace('if (value) total += value.label;', 'value ? (value.link = root, total += value.label) : total++;')
  const splitTail = transform(withTail)
  assert.ok(splitTail)
  assert.match(splitTail, /let __gea_loop_value[\w$]* = __gea_loop_root\.child/)
  assert.match(splitTail, /const __gea_loop_value[\w$]* = __gea_loop_root\.deletions/)
  assert.equal(runInNewContext(splitTail), runInNewContext(withTail))
  const observedTail = withTail.replace('return total;', 'return [total, value];')
  assert.doesNotMatch(transform(observedTail) ?? '', /let __gea_loop_value[\w$]* = __gea_loop_root\.child/)
  const readsOnFalse = withTail.replace('if (root.alternate)', 'else total += value?.length ?? 0; if (root.alternate)')
  assert.doesNotMatch(transform(readsOnFalse) ?? '', /let __gea_loop_value[\w$]* = __gea_loop_root\.child/)
  const laterRead = input.replace('if (root.alternate)', 'total += value?.length ?? 0; if (root.alternate)')
  const backedgeRead = input.replace('if (active &&', 'total += value?.length ?? 0; if (active &&')
  const capturedRead = input.replace('total += value[i]', 'total += (() => value[i])()')
  for (const observed of [laterRead, backedgeRead, capturedRead]) {
    assert.doesNotMatch(transform(observed) ?? '', /const __gea_loop_value = root\.deletions/)
  }
})

test('a strict parameter can hand off from a root value to a numeric loop offset', () => {
  const input = `
    'use strict';
    function measure(root) {
      let node = root.firstChild;
      root = 0;
      for (; node; node = node.nextSibling) root += node.length;
      return root;
    }
    measure({ firstChild: { length: 3, nextSibling: { length: 4 } } });
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let node = root\.firstChild;\s*let __gea_loop_root = 0;/)
  assert.match(rewritten, /return __gea_loop_root;/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const sloppy = input.replace("'use strict';", '')
  assert.doesNotMatch(transform(sloppy) ?? '', /let __gea_loop_root = 0;/)
  const observesArguments = input.replace('return root;', 'return [root, arguments[0]];')
  assert.doesNotMatch(transform(observesArguments) ?? '', /let __gea_loop_root = 0;/)
})

test('a returning branch can reuse an earlier array binding for a member value', () => {
  const input = `
    function inspect(empty, root) {
      var items = [];
      if (empty && items.length === 0) {
        items = root;
        const next = items.next;
        items = next;
        return items?.label;
      }
      items.push('array');
      return items[0];
    }
    JSON.stringify([inspect(true, { next: { label: 'record' } }), inspect(false, {})]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_items = root/)
  assert.match(rewritten, /return __gea_loop_items\?\.label/)
  assert.match(rewritten, /items\.push\('array'\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const captured = input.replace('const next = items.next;', 'const next = (() => items.next)();')
  assert.doesNotMatch(transform(captured) ?? '', /let __gea_loop_items = root/)
  const catches = input
    .replace('if (empty', 'try { if (empty')
    .replace("items.push('array');", "} catch { return items; } items.push('array');")
  assert.doesNotMatch(transform(catches) ?? '', /let __gea_loop_items = root/)
})

test('a nullable local can pass its old value to the call that replaces it', () => {
  const input = `
    let order = '';
    function source(enabled) { return enabled ? { value: 'ready' } : null; }
    function describe(entry) { order += entry.value; return { label: 'native' }; }
    function read(enabled) {
      var entry = source(enabled);
      if (null === entry) return 'none';
      entry = describe(entry);
      return entry.label;
    }
    JSON.stringify([read(false), read(true), order]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_entry = describe\(entry\)/)
  assert.match(rewritten, /return __gea_loop_entry\.label/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const captured = input.replace('return entry.label;', 'return (() => entry.label)();')
  assert.doesNotMatch(transform(captured) ?? '', /let __gea_loop_entry = describe/)
})

test('a local call result used as an array element retains its own lifetime', () => {
  const input = `
    let pending = null;
    function describe(value, source) { return { value, source, stack: 'captured' }; }
    function install(source) {
      var issue = Error('initial');
      issue = describe(issue, source);
      null === pending ? (pending = [issue]) : pending.push(issue);
      /* before reset */
      switch (source.tag) {
        case 1:
          issue = source.stateNode;
          if (issue && typeof issue.handle === 'function') issue.handle();
          break;
      }
    }
    install({tag: 1, stateNode: {handle() {}}});
    install({tag: 2});
    JSON.stringify(pending.map(item => [item.value.message, item.stack]));
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_issue = describe\(issue, source\)/)
  assert.match(rewritten, /pending = \[__gea_loop_issue\]/)
  assert.match(rewritten, /case 1:\s*issue = source.stateNode/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const shared = input.replace('/* before reset */', 'if (issue.stack) pending.push(issue);')
  assert.doesNotMatch(transform(shared) ?? shared, /let __gea_loop_issue = describe/)
})

test('a guarded call separates its input from the values forwarded after the call', () => {
  const input = `
    function parent(record) { return record.parent; }
    function instance(record) { return record.stateNode; }
    function owner(element) { return element.owner; }
    let seen = '';
    function observe(value) { seen += value.text; }
    function visit(record) {
      var cursor = parent(record);
      null !== cursor && (
        (cursor = instance(cursor)),
        (cursor = owner(cursor).activeElement),
        null !== cursor && observe(cursor)
      );
      /* outside */
    }
    visit({ parent: { stateNode: { owner: { activeElement: { text: 'active' } } } } });
    visit({ parent: null });
    seen;
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_cursor = instance\(cursor\)/)
  assert.match(rewritten, /owner\(__gea_loop_cursor\)\.activeElement/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const escaped = input.replace('/* outside */', 'if (cursor) observe(cursor);')
  assert.doesNotMatch(transform(escaped) ?? escaped, /__gea_loop_cursor = instance/)
})

test('a conditional numeric reset isolates an index from an earlier object', () => {
  const input = `
    function run(reverse) {
      const list = ['a', 'b'];
      let result = '';
      if (reverse) {
        var index = Object({ first: 'start' });
        result = index.first;
      }
      for (index = reverse ? list.length - 1 : 0; index !== (reverse ? -1 : list.length);) {
        result += list[index];
        index += reverse ? -1 : 1;
      }
      return result;
    }
    JSON.stringify([run(false), run(true)]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(__gea_loop_index = reverse/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('list.length - 1 : 0', 'index.first.length - 1 : 0')), null)
})

test('a counter declaration can reset a reused property result', () => {
  const input = `
    function count(box) {
      let found = box.members;
      if (found.has('a')) {
        for (var i = found = 0; i < 3; i++) found++;
        return found;
      }
      return 0;
    }
    count({ members: new Set(['a']) });
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /var i = __gea_loop_found = 0/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('i = found = 0', 'i = found = found.size - 1')), null)
})

test('a selected tuple element keeps later reads off the tuple binding', () => {
  const input = `
    function select(reverse) {
      var visible = [{ id: 'a' }, { id: 'b' }];
      visible = reverse ? visible[1] || visible[0] : visible[0];
      return visible.id;
    }
    select(true);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_visible = reverse \? visible\[1\]/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return visible.id', 'return (() => visible.id)()')), null)
})

test('a returning block can reuse a flag for a conditionally selected property', () => {
  const input = `
    function select(value, enabled) {
      let result = enabled === true;
      if (result && value) {
        result = 'host' in value ? value.host : null;
        if (result !== null) return result.label;
        return '';
      }
      return result;
    }
    return JSON.stringify([select({ host: { label: 'host' } }, true), select(null, false)]);
  `
  const script = '(function () {' + input + '})()'
  const rewritten = transform(script)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_result = 'host' in value/)
  assert.equal(runInNewContext(rewritten), runInNewContext(script))
  const inTry = script
    .replace('if (result && value)', 'try { if (result && value)')
    .replace('return result;', '} finally { void result; } return result;')
  assert.doesNotMatch(transform(inTry) ?? inTry, /let __gea_loop_result = 'host'/)
})

test('a labeled member traversal has a loop-local binding after an unrelated call result', () => {
  const input = `
    function create() { return { tag() { return 'created' } } }
    function run(root) {
      var document = create();
      let summary = document.tag();
      walk: for (document = root.child; document !== null;) {
        summary += document.tag;
        if (document.stop) break walk;
        document = document.next;
      }
      return summary;
    }
    run({child: {tag: ' A', next: {tag: ' B', stop: true}}})
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(let __gea_loop_document = root\.child/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return summary', 'return summary + document.tag')), null)
  assert.equal(transform(input.replace('document = root.child', 'document = document.child')), null)
  assert.equal(transform(input.replace('summary += document.tag', 'summary += (() => document.tag)()')), null)
})

test('a nested tail traversal leaves the outer iteration snapshot intact', () => {
  const input = `
    function walk(root, marker) {
      let trace = '';
      for (let cursor = root; cursor !== null;) {
        var item = cursor;
        trace += item.tag;
        if (item.child) cursor = item.child;
        else stop: for (item = marker; cursor !== null;) {
          if (cursor === item) break stop;
          trace += item;
          cursor = cursor.next;
        }
      }
      return trace;
    }
    walk({tag: 'a', child: {tag: 'b', next: null}}, '!')
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_item = marker/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('return trace;', 'return trace + item;')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_item/)
})

test('a member-driven expression loop separates from its earlier callable result', () => {
  const input = `
    function restore(window, prior, trace) {
      if (window.getSelection) {
        var selection = window.getSelection();
        if (selection.anchorNode !== prior) selection.removeAllRanges();
      }
      for (selection = prior; (selection = selection.parentNode);)
        1 === selection.nodeType && trace.push(selection.label);
      return trace.join(',');
    }
    const trace = [];
    const top = {nodeType: 1, label: 'top', get parentNode() { trace.push('top parent'); return null; }};
    const leaf = {get parentNode() { trace.push('leaf parent'); return top; }};
    const window = {getSelection() { return {anchorNode: null, removeAllRanges() { trace.push('cleared'); }}; }};
    restore(window, leaf, trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /var selection = window\.getSelection\(\)/)
  assert.match(rewritten, /for \(let __gea_loop_selection = prior; \(__gea_loop_selection = __gea_loop_selection\.parentNode\);\)/)
  assert.equal(runInNewContext(rewritten), 'cleared,leaf parent,top,top parent')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace("return trace.join(',');", 'return selection;')), null)
  assert.equal(transform(input.replace('trace.push(selection.label)', 'trace.push(() => selection.label)')), null)
  assert.equal(transform(input.replace('    for (selection = prior;', '    while (true) for (selection = prior;')), null)
})

test('a terminating switch arm can use a local for a reassigned parameter', () => {
  const text = `
    function write(key, value) {
      let result = '';
      switch (key) {
        case 'html':
          if (value !== null) {
            key = value.html;
            if (key != null) result = key;
          }
          break;
        default:
          return (key + ':default');
      }
      return result;
    }
    JSON.stringify([write('html', { html: 'body' }), write('title', null)]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_key = value.html/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('return result;', 'return key;')), null)
})

test('bitwise reads can use the original stored mask before a binding is reused', () => {
  const text = `
    function recover(enabled, mask) {
      var value = false;
      let result = 0;
      do {
        if (enabled) {
          value = mask;
          if (3 & value) result |= value;
          result |= 8 & value;
          value = ["recovered"];
          if (value.length) result |= 16;
          value = false;
        }
      } while (false);
      return [result, value];
    }
    JSON.stringify([recover(true, 9), recover(false, 9)]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_value = mask/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('if (3 & value) result |= value;', 'if (3 & value) value = 2;')), null)
})

test('a labeled recovery block can separate a temporary from an exit status overwritten on every exit', () => {
  const text = `
    function recover(early) {
      var status = 1;
      const errors = ["retry"];
      let result = "";
      do {
        recovery: {
          status = errors;
          if (early) { status = 4; break recovery; }
          result = status[0];
          status = 3;
        }
      } while (false);
      return [status, result];
    }
    JSON.stringify([recover(true), recover(false)]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_status = errors/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('status = 4; break', 'break')), null)
})

test('a terminal switch arm can reuse a binding for a guarded member read', () => {
  const text = `
    function recover(source) {
      var value = Error("original");
      const previous = value.message;
      do {
        switch (source.kind) {
          case 1:
            source.seen = true;
            value = source.instance;
            if (value !== null && typeof value.handle === "function") return previous + value.handle();
            break;
        }
      } while (false);
      return previous;
    }
    JSON.stringify([recover({ kind: 1, instance: null }), recover({ kind: 1, instance: { handle() { return " recovered" } } })]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = source.instance/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('switch (source.kind)', 'console.log(value); switch (source.kind)')), null)
})

test('a guarded lookup uses a separate binding from its incoming parameter', () => {
  const text = `
    const lookup = new Map([["yes", { label: "saved" }]]);
    function inspect(options, key) {
      const entered = options;
      return (options = lookup.get(key)) && [entered, options.label];
    }
    JSON.stringify([inspect("incoming", "yes"), inspect("incoming", "no")]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_options;/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.match(runInNewContext(rewritten), /incoming/)
  assert.equal(transform(text.replace('return (options', 'for (;;) return (options')), null)
})

test('a trailing comma store splits a parameter within a terminal ordinary branch', () => {
  const text = `
    "use strict";
    const trace = [];
    function choose(visit, before, parent) {
      if (visit)
        before
          ? trace.push(parent.label)
          : (trace.push(parent.label), (parent = parent.replacement), parent !== null && trace.push(parent.label)),
          trace.push("tail");
      else if (parent.child) {
        parent = parent.child;
        choose(true, true, parent);
      }
    }
    const root = {label: "root", get replacement() { trace.push("get"); return {label: "replacement"}; }, child: {label: "child"}};
    choose(true, false, root);
    choose(false, false, root);
    try { choose(true, false, {label: "throwing", get replacement() { throw 7; }}); } catch (error) { trace.push(error); }
    JSON.stringify(trace);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_parent = parent.replacement/)
  assert.match(rewritten, /trace.push\(__gea_loop_parent.label\)/)
  assert.match(rewritten, /choose\(true, true, parent\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('trace.push("tail")', 'trace.push(parent.label)')), null)
  assert.equal(transform(text.replace('trace.push("tail")', 'trace.push(() => parent.label)')), null)
  assert.equal(transform(text.replace('trace.push("tail")', 'trace.push(arguments[2])')), null)
  assert.equal(transform(text.replace('"use strict";', '')), null)
})

test('a guarded comma sequence can reuse a parameter only within a terminating switch arm', () => {
  const text = `
    function inspect(kind, value, source) {
      let trace = [];
      switch (kind) {
        case "reset":
          trace.push(value.name);
          source !== null && ((value = source.payload), value !== null && trace.push(value.label));
          break;
        case "read":
          trace.push(value.name);
          break;
      }
      return trace;
    }
    JSON.stringify([inspect("reset", {name: "old"}, {payload: {label: "new"}}), inspect("read", {name: "sibling"}, null)]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value; source !== null/)
  assert.match(rewritten, /__gea_loop_value = source.payload/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('return trace;', 'return trace.concat(value);')), null)
  assert.equal(transform(text.replace('break;\n        case "read"', 'case "read"')), null)
  assert.equal(transform(text.replace('trace.push(value.label)', 'trace.push(() => value.label)')), null)

  const second = text.replace(
    'break;\n        case "read"',
    `
    source !== null && ((value = source.payload), value !== null && trace.push(value.label));
    break;
    case "read"`
  )
  const separate = transform(second)
  assert.ok(separate)
  assert.match(separate, /let __gea_loop_value_;/)
  assert.equal(runInNewContext(separate), runInNewContext(second))
  const earlyRead = second.replace(
    'source !== null && ((value = source.payload), value !== null && trace.push(value.label));\n    break;',
    'source !== null && (trace.push(value), (value = source.payload), value !== null && trace.push(value.label));\n    break;'
  )
  assert.equal(transform(earlyRead), null)
})

test('an exclusive switch branch can use a parameter local across a labelled exit', () => {
  const text = `
    function inspect(kind, value, source, first) {
      let trace = [];
      switch (kind) {
        case "reset":
          trace.push(value.name);
          if (first) {
            done: {
              value = source.payload;
              if (value.label) break done;
              value = source.fallback;
            }
            trace.push(value.label);
          } else {
            source ? ((value = source.fallback), trace.push(value.label)) : trace.push(value.name);
          }
          break;
        case "read":
          trace.push(value.name);
          break;
      }
      return trace;
    }
    const source = {payload: {}, fallback: {label: "new"}};
    JSON.stringify([inspect("reset", {name: "old"}, source, true), inspect("reset", {name: "old"}, source, false),
      inspect("reset", {name: "old"}, null, false), inspect("read", {name: "sibling"}, null)]);
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value; done:/)
  assert.match(rewritten, /source \? \(\(__gea_loop_value_ = source.fallback\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('return trace;', 'return trace.concat(value);')), null)
  const bypass = text.replace('done: {', 'done: { if (first) break done;')
  assert.match(transform(bypass) ?? bypass, /value = source.payload/)
  const falseArm = text.replace(
    'source ? ((value = source.fallback), trace.push(value.label)) : trace.push(value.name)',
    '!source ? trace.push(value.name) : ((value = source.fallback), trace.push(value.label))'
  )
  const falseRewritten = transform(falseArm)
  assert.ok(falseRewritten)
  assert.match(falseRewritten, /trace.push\(value.name\) : \(\(__gea_loop_value_ = source.fallback\)/)
  assert.equal(runInNewContext(falseRewritten), runInNewContext(text))
})

test('a disjoint branch can give a reused function binding a fresh call-result range', () => {
  const text = `
    let calls = 0;
    function run(construct, create) {
      if (construct) {
        var reused = function () { calls += 10 };
        reused();
      } else {
        (reused = create()) && typeof reused.catch === "function" && reused.catch();
      }
    }
    run(true, () => { throw Error("wrong branch") });
    run(false, () => (calls++, null));
    run(false, () => (calls++, { catch() { calls += 2 } }));
    calls;
  `
  const rewritten = transform(text)
  assert.ok(rewritten)
  assert.match(rewritten, /const \w+ = create\(\);/)
  assert.equal(runInNewContext(rewritten), 14)
  assert.equal(runInNewContext(rewritten), runInNewContext(text))
  assert.equal(transform(text.replace('    }\n    run(true', '      return reused;\n    }\n    run(true')), null)
})

test('a numeric for declaration can be split from a later dominating store', () => {
  const rewritten = transform(source)
  assert.ok(rewritten)
  assert.match(rewritten, /var i = \{ label/)
  assert.equal(runInNewContext(rewritten), '["abnode","node"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(source))
})

test('a numeric for declaration is preserved if another context can observe the old value', () => {
  for (const text of [
    source.replace('i = { label', 'seen += i; i = { label'),
    source.replace('return seen', 'const capture = () => i; return seen'),
    source.replace('if (active)', 'while (active)'),
    source.replace('i = { label: "node" }', 'if (active) { i = { label: "node" } }')
  ]) {
    assert.equal(transform(text), null)
  }
})

test('a short-circuit loop condition can introduce its own temporary before a final reset', () => {
  const conditional = `
    function read(flag) {
      const queue = [{ ready: true, label: 'a' }]
      let result = ''
      for (var i = 0; i < 1; i++) queue[i]
      for (; flag && queue.length && ((i = queue[0]), i.ready); ) {
        result += i.label
        queue.shift()
      }
      i = ['tail']
      return result + i[0]
    }
    JSON.stringify([read(true), read(false)])
  `
  const rewritten = transform(conditional)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '["atail","tail"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(conditional))
  assert.equal(transform(conditional.replace("i = ['tail']", '')), null)
  assert.equal(transform(conditional.replace('i = queue[0]', 'i = queue[i]')), null)
})

test('a switch can isolate a numeric counter when each observing arm overwrites the old cell', () => {
  const switched = `
    function read(kind) {
      let result = ''
      switch (kind) {
        case 0:
          for (var i = 0; i < 2; i++) result += i
        case 1:
          i = { label: 'a' }
          result += i.label
          break
        default:
          i = { label: 'b' }
          result += i.label
      }
      return result
    }
    JSON.stringify([read(0), read(1), read(2)])
  `
  const rewritten = transform(switched)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '["01a","a","b"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(switched))
  assert.equal(transform(switched.replace("i = { label: 'a' }", '')), null)
  assert.equal(transform(switched.replace('return result', 'return result + i')), null)
})

test('an adjacent call consumes a separate arithmetic snapshot before overwriting the old cell', () => {
  const input = `
    const seen = [];
    function clock() { seen.push('clock'); return 3; }
    function wait(state, delay) {
      seen.push('wait', delay);
      if (state.abort) throw Error('abrupt');
      return () => seen.push('commit');
    }
    function run(state, mask) {
      let scratch = state.active;
      if (scratch)
        if (((scratch = mask === 1 ? 200 - clock() : mask === 2 ? 300 - clock() : 0),
             (scratch = wait(state, scratch)), scratch !== null)) scratch();
    }
    run({ active: false }, 1);
    run({ active: true }, 2);
    try { run({ active: true, abort: true }, 1); } catch (error) { seen.push(error.message); }
    JSON.stringify(seen);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_scratch;/)
  assert.match(rewritten, /__gea_loop_scratch = mask === 1/)
  assert.match(rewritten, /scratch = wait\(state, __gea_loop_scratch\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('if (scratch)', 'const read = () => scratch; if (scratch)')), null)
  assert.equal(transform(input.replace('wait(state, scratch)', 'wait(state, scratch, scratch)')), null)
  const trapped = input
    .replace('if (scratch)', 'try { if (scratch)')
    .replace('scratch();', 'scratch(); } catch (error) { seen.push(scratch); }')
  assert.equal(transform(trapped), null)
})

test('a terminal switch guard keeps a nullable snapshot separate from the flag mask', () => {
  const input = `
    const seen = [];
    function visit(node) {
      var state = node.flags;
      switch (node.tag) {
        case 1:
          state & 2 && ((state = null), null !== node.previous && (state = node.previous.current),
            state !== node.current && (seen.push('change'), null != state && seen.push(state.value)));
          break;
        default:
          seen.push(state);
      }
    }
    visit({flags: 0, tag: 1, get previous() { throw Error('inactive') }});
    visit({flags: 2, tag: 1, previous: null, current: {}});
    visit({flags: 2, tag: 1, previous: {get current() { seen.push('get'); return {value: 7} }}, current: {}});
    try { visit({flags: 2, tag: 1, previous: {get current() { throw Error('abrupt') }}}); }
    catch (error) { seen.push(error.message); }
    visit({flags: 3, tag: 2});
    JSON.stringify(seen);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_state = null; state & 2/)
  assert.match(rewritten, /__gea_loop_state = node.previous.current/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('break;', 'seen.push(state); break;')), null)
  assert.equal(transform(input.replace('var state = node.flags;', 'var state = node.flags; const read = () => state;')), null)
})

test('a terminal compared call uses the new member snapshot without the earlier guarded value', () => {
  const input = `
    const seen = [];
    function select(value, change) { seen.push('call', value); return value + change; }
    function visit(holder, cursor, change) {
      var first = holder.state;
      null !== first && seen.push('earlier', first.value);
      first = cursor.current;
      var selected = select(first, change);
      first !== selected && seen.push('changed', selected);
    }
    visit({state: {value: 4}}, {get current() { seen.push('read'); return 3 }}, 1);
    visit({state: null}, {current: 1}, 0);
    try { visit({state: null}, {get current() { throw Error('abrupt') }}, 1); }
    catch (error) { seen.push(error.message); }
    JSON.stringify(seen);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_first = cursor.current/)
  assert.match(rewritten, /select\(__gea_loop_first, change\)/)
  assert.match(rewritten, /__gea_loop_first !== selected/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('selected);', 'selected, first);')), null)
  assert.equal(transform(input.replace('first = cursor.current;', 'const saved = () => first; first = cursor.current;')), null)
})

test('a standalone numeric reset separates an earlier Boolean flag from an accumulator', () => {
  const accumulation = `
    function sum(skip) {
      var total = !1
      if (skip) total = !0
      if (total) return -1
      total = 0
      for (var i = 0; i < 3; i++) total += i
      return total
    }
    JSON.stringify([sum(false), sum(true)])
  `
  const rewritten = transform(accumulation)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_total = 0/)
  assert.equal(runInNewContext(rewritten), '[3,-1]')
  assert.equal(runInNewContext(rewritten), runInNewContext(accumulation))
  assert.equal(transform(accumulation.replace('total = 0', 'if (skip) { total = 0 }')), null)
  assert.equal(transform(accumulation.replace('total = 0', 'const read = () => total; total = 0')), null)
})

test('a consumed snapshot in a try block separates from its earlier priority', () => {
  const snapshot = `
    var pending = { id: 3 }
    const seen = []
    function getPriority() { return 12 }
    function consume(value) { seen.push(value.id, pending) }
    function flush() {
      var priority = getPriority()
      try {
        seen.push(priority)
        priority = pending
        pending = null
        consume(priority)
      } finally {
        seen.push('restored')
      }
    }
    flush()
    JSON.stringify(seen)
  `
  const rewritten = transform(snapshot)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_priority = pending/)
  assert.match(rewritten, /consume\(__gea_loop_priority\)/)
  assert.equal(runInNewContext(rewritten), '[12,3,null,"restored"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(snapshot))
  assert.equal(transform(snapshot.replace("seen.push('restored')", 'seen.push(priority)')), null)
  assert.equal(transform(snapshot.replace('consume(priority)', 'consume(() => priority)')), null)
  assert.equal(transform(snapshot.replace('consume(priority)', 'consume(priority); consume({ priority })')), null)
  assert.equal(transform(snapshot.replace('pending = null', 'pending = {}')), null)
})

test('a restored slot snapshot has its own lifetime through finally', () => {
  const snapshot = `
    const seen = []
    const seed = { id: 7 }
    const shared = { transition: { tag: 'saved' } }
    let priority = 12
    function flush(enabled, explode) {
      var cursor = seed
      seen.push(cursor.id)
      var previous
      if (enabled) {
        cursor = shared.transition
        previous = priority
        priority = 2
        shared.transition = null
        try {
          seen.push(shared.transition, priority)
          if (explode) throw 'body'
        } finally {
          (shared.transition = cursor), (priority = previous)
        }
      }
      for (let i = 0; i < 1; i++)
        (cursor = i + 19), seen.push(cursor)
    }
    flush(true, false)
    try { flush(true, true) } catch (error) { seen.push(error) }
    flush(false, false)
    seen.push(shared.transition.tag, priority)
    JSON.stringify(seen)
  `
  const rewritten = transform(snapshot)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_cursor = shared\.transition/)
  assert.match(rewritten, /shared\.transition = __gea_loop_cursor/)
  assert.equal(runInNewContext(rewritten), '[7,null,2,19,7,null,2,"body",7,19,"saved",12]')
  assert.equal(runInNewContext(rewritten), runInNewContext(snapshot))
  const observesLater = snapshot.replace('      for (let i', '      seen.push(cursor); for (let i')
  assert.doesNotMatch(transform(observesLater) ?? '', /const __gea_loop_cursor = shared\.transition/)
  const capturesDuring = snapshot.replace('if (explode) throw', 'seen.push(() => cursor); if (explode) throw')
  assert.doesNotMatch(transform(capturesDuring) ?? '', /const __gea_loop_cursor = shared\.transition/)
})

test('a saved formal does not merge an earlier scalar with its finally snapshot', () => {
  const input = `
    const shared = { transition: {label: 'saved'} };
    const trace = [];
    function run(lane, active, fail) {
      trace.push(lane);
      lane = active === true;
      if (lane) {
        lane = shared.transition;
        shared.transition = null;
        trace.push('setup');
        try {
          trace.push(shared.transition);
          if (fail) throw Error('failed');
        } finally {
          (trace.push('before'), shared.transition = lane, trace.push('after'));
        }
      }
    }
    run(7, false, false);
    try { run(9, true, true); } catch (error) { trace.push(error.message); }
    JSON.stringify([trace, shared.transition]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_lane = shared.transition/)
  assert.match(rewritten, /shared.transition = __gea_loop_lane/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace("trace.push('setup')", 'trace.push(arguments[0])')), null)
  assert.equal(transform(input.replace('trace.push(shared.transition)', 'trace.push(() => lane)')), null)
  assert.equal(transform(input.replace('    }\n    run(7', '      trace.push(lane);\n    }\n    run(7')), null)
})

test('a property reset before a guarded return can use its own local', () => {
  const properties = `
    function priority(state, target) {
      var value = state.priority
      if (value !== 0) return value
      value = target.event
      return void 0 === value ? 32 : value.type
    }
    JSON.stringify([priority({priority: 3}, {}), priority({priority: 0}, {}), priority({priority: 0}, {event: {type: 7}})])
  `
  const rewritten = transform(properties)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '[3,32,7]')
  assert.equal(runInNewContext(rewritten), runInNewContext(properties))
  assert.equal(transform(properties.replace('target.event', 'value.event')), null)
})

test('a for-in key can be independent of a value stored after its last enumeration', () => {
  const enumeration = `
    function sample(keep) {
      const source = { first: 1, second: 2 }
      let result = ''
      if (keep) for (var key in source) result += key
      key = Boolean(keep)
      return result + String(key)
    }
    JSON.stringify([sample(false), sample(true)])
  `
  const rewritten = transform(enumeration)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '["false","firstsecondtrue"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(enumeration))
  assert.equal(transform(enumeration.replace('key = Boolean(keep)', 'result += key; key = Boolean(keep)')), null)
})

test('a default arm can keep its own value after a sibling case narrowed the original var', () => {
  const input = `
    function pick(value) {
      let result = ''
      switch (value) {
        case 2:
        case 3:
          var reason = value
          result += reason
          break
        default:
          (reason = value), (value = 0), (result += reason)
      }
      return result
    }
    for (let n = 0; n < 1; n++) {}
    JSON.stringify([pick(2), pick(5)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '["2","5"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return result', 'return reason')), null)
})

test('a fresh object receiving a member store can leave an earlier scalar in its own binding', () => {
  const input = `
    function make() { return { value: 0 } }
    function sample() {
      let item = 'old'
      const old = item
      item = make()
      item.value = 4
      return old + item.value
    }
    for (let n = 0; n < 1; n++) {}
    sample()
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), 'old4')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('item = make()', 'item = make(item)')), null)
})

test('a local can take a record after its earlier numeric reads have finished', () => {
  const input = `
    const counter = 4
    const active = { value: 7, alternate: { value: 9 } }
    function read() {
      var index = counter
      const first = index + 1
      index = active
      index.value && ((index = index.alternate), (index.value += first))
      return index.value
    }
    for (let n = 0; n < 1; n++) {}
    read()
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), 14)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('index = active', 'index = index.alternate')), null)
})

test('an array reset can stay local when later reads follow independent overwrites', () => {
  const input = `
    function run(flag) {
      let total = 0
      if (flag) {
        var value = flag === true
        if (value) total++
        value = []
        for (let n = 0; n < 2; n++) value.push(n)
        total += value.length
      }
      if (flag) (total += 1), (value = { amount: 5 }), (total += value.amount)
      return total
    }
    JSON.stringify([run(false), run(true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '[0,9]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('(value = { amount: 5 }), ', '')), null)
})

test('a conditional initializer supplies an early call before a separate comma lifetime', () => {
  const input = `
    const trace = [];
    function consume(value) { trace.push(value.name); return false; }
    function run(target, skip) {
      var value = target.self === target ? target.top : target.owner;
      skip || consume(value) || ((value = { marker: 'later' }), trace.push(value.marker), (value = []), trace.push(value.length));
    }
    const root = {
      get self() { trace.push('self'); return root; },
      get top() { trace.push('top'); return { name: 'document' }; }
    };
    const child = { get owner() { trace.push('owner'); return { name: 'ownerDocument' }; } };
    run(root, false);
    run(child, false);
    run(root, true);
    try { run(null, true); } catch { trace.push('caught'); }
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /var value; const __gea_loop_value = target.self === target/)
  assert.match(rewritten, /consume\(__gea_loop_value\)/)
  assert.match(rewritten, /value = \{ marker: 'later' \}/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const earlier = input.replace("value = { marker: 'later' }", 'value = { marker: value.name }')
  assert.equal(transform(earlier), null)
  const observable = input.replace('skip || consume(value)', 'trace.push(() => value); skip || consume(value)')
  assert.equal(transform(observable), null)
})

test('a conditional switch lifetime ends before independently overwritten post-switch reads', () => {
  const input = `
    const trace = [];
    const fallback = { marker: 'fallback' };
    function get(input) { trace.push('get'); return input; }
    function run(input, type, later) {
      var value = 0;
      trace.push(value);
      value = input ? get(input) : fallback;
      switch (type) {
        case 'focus': trace.push(value.marker); break;
        default: trace.push('default');
      }
      later && ((value = [1]), trace.push(value.length));
      later && ((value = { message: 'last' }), trace.push(value.message));
    }
    run({ marker: 'native' }, 'focus', true);
    run(null, 'focus', false);
    run(null, 'ignore', true);
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = input \? get\(input\) : fallback/)
  assert.match(rewritten, /trace.push\(__gea_loop_value\.marker\)/)
  assert.match(rewritten, /value = \[1\]\), trace.push\(value\.length\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const observed = input.replace('later && ((value = [1])', 'trace.push(value.marker); later && ((value = [1])')
  const retained = transform(observed)
  assert.ok(retained)
  assert.match(retained, /__gea_loop_value = \[1\]\), trace.push\(__gea_loop_value\.length\)/)
  assert.equal(runInNewContext(retained), runInNewContext(observed))
  const captured = input.replace('later && ((value = [1])', 'trace.push(() => value); later && ((value = [1])')
  assert.equal(transform(captured), null)
})

test('a later array reset keeps a guarded member fallback in its original lifetime', () => {
  const input = `
    const trace = [];
    const fallback = { createRange() { trace.push('fallback'); } };
    function restore(focus, makeRange) {
      if (focus) {
        if (makeRange) {
          var doc = focus.ownerDocument || fallback;
          try { doc.createRange(); } catch { trace.push('caught'); }
        }
        doc = [];
        for (let cursor = focus; (cursor = cursor.parentNode);) {
          if (cursor.nodeType === 1) doc.push(cursor.nodeType);
        }
        trace.push(doc.length);
      }
    }
    const parent = {nodeType: 1, parentNode: null};
    const focused = {
      get ownerDocument() { trace.push('owner'); return {}; },
      parentNode: parent
    };
    restore(focused, true);
    restore({ parentNode: parent }, true);
    restore(focused, false);
    restore(null, true);
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /var doc = focus.ownerDocument \|\| fallback/)
  assert.match(rewritten, /let __gea_loop_doc = \[\]/)
  assert.match(rewritten, /__gea_loop_doc\.push/)
  assert.equal(runInNewContext(rewritten), '["owner","caught",1,"fallback",1,1]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const after = input.replace('trace.push(doc.length);\n      }', 'trace.push(doc.length);\n      }\n      trace.push(doc);')
  assert.doesNotMatch(transform(after) ?? after, /let __gea_loop_doc/)
  const capture = input.replace('trace.push(doc.length);', 'trace.push(() => doc.length);')
  assert.doesNotMatch(transform(capture) ?? capture, /let __gea_loop_doc/)
})

test('a member traversal and array accumulator can split independent names in the same loop', () => {
  const input = `
    const trace = [];
    const fallback = { open() { trace.push('fallback'); } };
    function collect(root, active) {
      if (root) {
        if (active) {
          var result = root.ownerDocument || fallback;
          var cursor = {marker:1};
          try { result.open(); } catch { trace.push('caught'); }
          trace.push(cursor.marker);
        }
        result = [];
        for (cursor = root; (cursor = cursor.parent);)
          cursor.value !== undefined && result.push(cursor.value);
        trace.push(result.length);
      }
    }
    collect({parent:{value:7,parent:{value:9,parent:null}}}, true);
    JSON.stringify(trace);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_result = \[\]/)
  assert.match(output, /let __gea_loop_cursor = root/)
  assert.match(output, /__gea_loop_result.push\(__gea_loop_cursor.value\)/)
  assert.equal(runInNewContext(output), '["fallback",1,2]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('trace.push(result.length);', 'trace.push(cursor, result.length);')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_cursor/)
})

test('a listener array and a constructor can occupy disjoint ranges of the same original var', () => {
  const input = `
    function Standard() { this.amount = 3 }
    function Alternate() { this.amount = 5 }
    function run(flag) {
      let total = 0
      if (flag) {
        var value = flag === true
        if (value) total++
        value = []
        for (let n = 0; n < 2; n++) value.push(n)
        total += value.length
      }
      if (flag) {
        value = Standard
        if (flag) value = Alternate
        total += new value().amount
      }
      return total
    }
    JSON.stringify([run(false), run(true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = \[\]/)
  assert.match(rewritten, /let __gea_loop_value_ = Standard/)
  assert.equal(runInNewContext(rewritten), '[0,8]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a conditional construction can keep its constructor, instance and next value separate', () => {
  const input = `
    function Event() { this.amount = 3 }
    function run(enabled) {
      var value = false
      let total = value ? 1 : 0
      value = Event
      total += new value().amount
      enabled && ((value = new value()), (value.amount = 8), (total += value.amount))
      value = 4
      return total + value
    }
    for (let n = 0; n < 1; n++) {}
    JSON.stringify([run(false), run(true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value_;/)
  assert.match(rewritten, /let __gea_loop_value__ = 4/)
  assert.equal(runInNewContext(rewritten), '[7,15]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const live = input.replace('value = 4', 'total += typeof value === "object" ? value.amount : 0; value = 4')
  const transformedLive = transform(live)
  assert.ok(transformedLive)
  assert.doesNotMatch(transformedLive, /let __gea_loop_value_;/)
  assert.equal(runInNewContext(transformedLive), runInNewContext(live))
})

test('a conditional call result retires before a later independent overwrite', () => {
  const input = `
    function run(mode, current, choosing, pending) {
      let selected = 0
      let seen = false
      function recover(prior) { return prior ? { firstChild: 7 } : null }
      switch (mode) {
        case 16:
          var reused = pending.props
          return reused
        case 5:
          if (!current && choosing) {
            if ((seen = reused = pending.hydratable))
              (reused = recover(reused)), null !== reused
                ? (selected = reused.firstChild, seen = true)
                : (seen = false);
            seen || selected++
          }
          selected += 2
          reused = pending.children
          return ([selected, reused])
        default: return pending.children
      }
    }
    JSON.stringify([
      run(5, null, true, {hydratable: {}, children: 'text'}),
      run(5, null, true, {hydratable: null, children: 'missing'}),
      run(5, {}, true, {children: 'skip'}),
      run(16, null, false, {props: 'pending'})
    ])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_reused = recover\(__gea_loop_reused\)/)
  assert.match(rewritten, /__gea_loop_reused\.firstChild/)
  assert.equal(runInNewContext(rewritten), '[[9,"text"],[3,"missing"],[2,"skip"],"pending"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))

  const overlapping = input.replace('selected += 2', 'selected += reused ? 2 : 0')
  const captured = input.replace('function recover(prior) {', 'function recover(prior) { void reused;')
  const caught = input
    .replace('if (!current && choosing) {', 'try { if (!current && choosing) {')
    .replace('selected += 2', '} catch { selected = reused.firstChild } selected += 2')
  const killReadsOld = input.replace('reused = pending.children', 'reused = reused || pending.children')
  for (const unsafe of [overlapping, captured, caught, killReadsOld]) {
    assert.doesNotMatch(transform(unsafe) ?? '', /let __gea_loop_reused\s*[;=]/)
  }
})

test('a returning traversal arm can reuse the cursor without changing the next outer iteration', () => {
  const source = `
    if (false) { throw Error('unentered'); }
    function find(start) {
      outer: for (var cursor = start.parent; cursor; ) {
        if (cursor.entry) {
          cursor = cursor.entry;
          if (cursor.child)
            for (let i = 0; i < cursor.child.length; i++) {
              if ((cursor = cursor.child[i])) return cursor.label;
            }
          return cursor.label;
        }
        cursor = cursor.parent;
      }
      return null;
    }
    JSON.stringify([
      find({parent:{parent:{entry:{label:'base'}}}}),
      find({parent:{entry:{child:[{label:'nested'}]}}}),
      find({parent:null})
    ])
  `
  const rewritten = transform(source)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_cursor = cursor\.entry/)
  assert.match(rewritten, /return __gea_loop_cursor\.label/)
  assert.match(rewritten, /cursor = cursor\.parent/)
  assert.equal(runInNewContext(rewritten), '["base","nested",null]')
  assert.equal(runInNewContext(rewritten), runInNewContext(source))

  const resumed = source.replace('return cursor.label;', 'continue outer;')
  const escaped = source.replace('cursor = cursor.entry;', 'cursor = cursor.entry; const read = () => cursor; read();')
  const handled = source
    .replace('if (cursor.entry) {', 'try { if (cursor.entry) {')
    .replace('cursor = cursor.parent;', '} finally { void cursor; } cursor = cursor.parent;')
  for (const unsafe of [resumed, escaped, handled]) {
    assert.doesNotMatch(transform(unsafe) ?? '', /let __gea_loop_cursor = cursor\.entry/)
  }
})

test('a sibling switch case can start its own record binding after a scalar case', () => {
  const input = `
    const seed = 3
    const moduleData = { record: { amount: 8 } }
    function read(which) {
      let total = 0
      switch (which) {
        case 1:
          var value = seed
          total += value
          break
        case 2:
          value = moduleData.record
          total += value.amount
      }
      return total
    }
    for (let n = 0; n < 1; n++) {}
    JSON.stringify([read(1), read(2)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = moduleData.record/)
  assert.equal(runInNewContext(rewritten), '[3,8]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return total', 'return total + value')), null)
})

test('short-circuit record ranges stay independent across repeated loop iterations', () => {
  const input = `
    function apply(enabled) {
      let total = 0
      function measured() { total++; return { width: 3 } }
      const frames = [{ width: 1 }, { width: 2 }]
      for (let i = 0; i < 2; i++) {
        for (var stable = true, j = 0; j < 1; j++) {
          if (!enabled) stable = false
        }
        stable &&
          (total++, (stable = measured()), stable.width === 3) &&
          ((stable = frames[0]), (stable.width += 2),
           (stable = frames[1]), (stable.width += 3))
      }
      return [total, frames[0].width, frames[1].width]
    }
    JSON.stringify([apply(false), apply(true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_stable, __gea_loop_stable_;/)
  assert.equal(runInNewContext(rewritten), '[[0,1,2],[4,5,8]]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return [total,', 'return [stable, total,')), null)
})

test('a record reset feeding a declaration can retain earlier scalar reads', () => {
  const input = `
    const scalar = 3
    const record = { first: 5, second: 7 }
    function read() {
      var value = scalar
      let total = value
      try {
        value = record
        var first = value.first, second = value.second
        total += first + second
      } finally {
        total++
      }
      return total
    }
    for (let n = 0; n < 1; n++) {}
    read()
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), 16)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('total++', 'total += value.first')), null)
})

test('a record captured in a nested if guard keeps the original else association', () => {
  const input = `
    const root = { container: { nodeType: 9 } }
    function pick(enabled, requested) {
      var eligible = requested === true
      if (enabled)
        if (eligible && ((eligible = root.container), eligible.nodeType === 9))
          return 3
        else return 4
      return 2
    }
    for (let n = 0; n < 1; n++) {}
    JSON.stringify([pick(false, true), pick(true, false), pick(true, true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '[2,4,3]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return 2', 'return eligible')), null)
})

test('a terminal labeled block can overwrite a loop flag with a record', () => {
  const input = `
    function read(root, active) {
      var value = active === true, result = 0
      do {
        if (value) {
          done: {
            value = root
            if (value.skip) break done
            result = value.count
          }
        }
        break;
      } while (true)
      return result
    }
    JSON.stringify([read({ count: 4 }, true), read({ skip: true }, true), read({}, false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = root/)
  assert.equal(runInNewContext(rewritten), '[4,0,0]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('break done', 'continue')), null)
  assert.equal(transform(input.replace('return result', 'return value')), null)
  assert.equal(transform(input.replace('        break;', '        continue;')), null)
})

test('a numeric terminal switch can snapshot a reused loop value after an earlier side effect', () => {
  const input = `
    function read(active, status) {
      var value = active === true;
      const trace = [];
      do {
        if (value) trace.push('active');
        done: {
          trace.push('before');
          value = status;
          switch (value) {
            case 0: break done;
            case 1: break;
            default: throw Error('unknown');
          }
          trace.push(value);
        }
        break;
      } while (true);
      return trace;
    }
    JSON.stringify([read(true, 1), read(false, 0)]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = status/)
  assert.match(rewritten, /switch \(__gea_loop_value\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('case 0: break done;', 'case 0: continue;')), null)
  assert.equal(transform(input.replace('return trace;', 'return trace.concat(value);')), null)
  assert.equal(transform(input.replace('case 0: break done;', 'case value: break done;')), null)
})

test('a comma sequence can reuse a Boolean local when it returns immediately', () => {
  const input = `
    function read(active) {
      var flag = active === true
      let calls = ''
      if (flag)
        return ((calls += 'a'), (flag = calls ? 'word' : 'other'), calls + flag.toUpperCase())
      return flag
    }
    JSON.stringify([read(true), read(false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_flag/)
  assert.equal(runInNewContext(rewritten), '["aWORD",false]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const called = input.replace("calls ? 'word' : 'other'", 'String(calls)')
  const rewrittenCall = transform(called)
  assert.ok(rewrittenCall)
  assert.match(rewrittenCall, /__gea_loop_flag = String\(calls\)/)
  assert.equal(runInNewContext(rewrittenCall), runInNewContext(called))
  assert.equal(transform(input.replace("let calls = ''", "let calls = ''; const capture = () => flag")), null)
  assert.equal(
    transform(input.replace('if (flag)', 'if (flag) try {').replace('return flag', '} finally { console.log(flag) } return flag')),
    null
  )
})

test('a for-in source can overwrite a count with a property record', () => {
  const input = `
    function defaults(type, extra) {
      var count = arguments.length - 1
      const props = { original: count }
      if (type)
        for (const key in ((count = type.defaults), count))
          props[key] = count[key]
      return props
    }
    let evaluations = 0
    const type = { get defaults() { evaluations++; return { hello: 'world' } } }
    JSON.stringify([defaults(type, 'extra'), defaults(null), evaluations])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_count = type.defaults/)
  assert.equal(runInNewContext(rewritten), '[{"original":1,"hello":"world"},{"original":0},1]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return props', 'return count')), null)
  assert.equal(transform(input.replace('if (type)', 'while (type)')), null)
  assert.equal(transform(input.replace('for (const', 'iterate: for (const')), null)
})

test('a for-in key can use a separate binding before a hoisted var is initialized', () => {
  const input = `
    function read(config) {
      let result = ''
      if (config)
        for (key in config)
          if (key !== 'skip') result += key
      var key = arguments.length - 1
      return result + key
    }
    JSON.stringify([read({ a: 1, skip: 2, b: 3 }), read(null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(let __gea_loop_key in config\)/)
  assert.equal(runInNewContext(rewritten), '["ab0","0"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('arguments.length - 1', 'key - 1')), null)
  assert.equal(transform(input.replace('let result', 'const capture = () => key; let result')), null)
  assert.equal(transform(input.replace('var key', 'let key')), null)
})

test('an iterator method tested in an alternate loop arm has its own binding', () => {
  const input = `
    function pick(array, source) {
      let total = 0
      if (array)
        for (var i = 0; i < 2; i++) total += i
      else if (((i = getIterator(source)), 'function' === typeof i))
        for (source = i.call(source), i = 0; i < source.length; i++)
          total += source[i]
      else total = -1
      return total
    }
    function getIterator(source) { return source?.get }
    const source = { value: 3, get() { return [this.value, 5] } }
    JSON.stringify([pick(true, source), pick(false, source), pick(false, null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_i = getIterator\(source\)/)
  assert.equal(runInNewContext(rewritten), '[1,8,-1]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('else total = -1', 'else total = i')), null)
  assert.equal(transform(input.replace('i.call(source)', 'i.call(source, i)')), null)
})

test('a switch arm in a repeated loop can reuse an earlier loop counter', () => {
  const input = `
    function count(records) {
      let total = 0
      for (var i = 0; i < 2; i++) total += i
      for (const record of records) {
        switch (record.tag) {
          case 1:
            i = record.value
            i.visible && (total += i.size)
            break
          default:
            total += 2
        }
      }
      return total
    }
    JSON.stringify(count([{tag: 1, value: {visible: true, size: 7}}, {tag: 0}]))
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /case 1:\s+let __gea_loop_i = record.value/)
  assert.equal(runInNewContext(rewritten), '10')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('total += 2', 'total += i')), null)
})

test('a returned conditional arm can overwrite a scalar with a cache record', () => {
  const input = `
    function pick(enabled, fallback, owner) {
      var state = enabled === true
      if (state)
        return (fallback ? 2 : ((state = owner.cache), state.size))
      return 0
    }
    JSON.stringify([pick(true, true, null), pick(true, false, {cache:{size:7}}), pick(false, false, null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_state = owner.cache/)
  assert.equal(runInNewContext(rewritten), '[2,7,0]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return 0', 'return state')), null)
})

test('a do loop can keep a record in its final alternate comma sequence', () => {
  const input = `
    function read(active, record) {
      let total = 0, rounds = 0
      do {
        var flag = active === true
        if (flag) total += 1
        if (record)
          if (rounds === 0) total += 2
          else (flag = record), (total += flag.size)
      } while (++rounds < 2)
      return total
    }
    JSON.stringify([read(true, {size: 7}), read(false, null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_flag = record/)
  assert.equal(runInNewContext(rewritten), '[11,0]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('++rounds < 2', 'flag && ++rounds < 2')), null)
})

test('an earlier callback list stays independent of subsequent alternate overwrites', () => {
  const input = `
    function collect(queue, active, pending) {
      let total = 0, round = 0
      do {
        var value = active === true
        if (value) {
          queue && ((value = queue.callbacks), value.push(round))
        } else (value = {size: 3}), (total += value.size)
        if (!pending) total += 1
        else (value = pending), (total += value.size)
      } while (++round < 2)
      return total
    }
    const queue = {callbacks: []}
    JSON.stringify([collect(queue, true, {size:7}), collect(queue, false, null), queue.callbacks])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_value = queue.callbacks/)
  assert.match(rewritten, /__gea_loop_value_+ = pending/)
  assert.equal(runInNewContext(rewritten), '[14,8,[0,1]]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const observed = transform(input.replace('(value = {size: 3})', '(total += value ? 1 : 0)'))
  assert.ok(!observed?.includes('__gea_loop_value = queue.callbacks'))
})

test('a returned short-circuit sequence can turn a flag into an array index', () => {
  const input = `
    function pick(enabled, indexes) {
      for (var flag = false, n = 0; n < 1; n++) flag = enabled
      return (flag && ((flag = 3 - 1), indexes[flag]))
    }
    JSON.stringify([pick(true, [1,2,7]), pick(false, [])])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /indexes\[__gea_loop_flag\]/)
  assert.equal(runInNewContext(rewritten), '[7,false]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a map published through an assignment can share its original name with a counter', () => {
  const input = `
    let published
    function read(list) {
      var cache = (published = new Map())
      cache.set('size', list.length)
      let total = 0
      for (cache = 0; cache < list.length; cache++) total += list[cache]
      return total
    }
    JSON.stringify([read([2, 5]), published.get('size')])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(__gea_loop_cache = 0/)
  assert.equal(runInNewContext(rewritten), '[7,2]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a switch counter stays local when later uses follow their own overwrites', () => {
  const input = `
    function pick(kind, props) {
      var value = false
      let total = ''
      switch(kind) {
        case 1:
          for (value = 0; value < 2; value++) total += value
          break
        case 2:
          if (props.length && ((value = props[0]), value !== null)) total += value
          return total
      }
      props.length && ((value = props[0]), value !== null && (total += value))
      return total
    }
    JSON.stringify([pick(1,['a']), pick(2,['b']), pick(0,[])])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /for \(let __gea_loop_value = 0/)
  assert.equal(runInNewContext(rewritten), '["01a","b",""]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return total\n    }', 'return total + value\n    }')), null)
})

test('a marker read can stay separate from a flag and a later callback', () => {
  const input = `
    function pick(root, node) {
      let result = 0
      if (node) {
        for (var flag = root, i = 0; i < 1; i++) if (flag) result++
        flag = node.data
        result = 'A' === flag || 'B' === flag ? result + 2 : result
      }
      flag = () => result
      return flag()
    }
    JSON.stringify([pick(true,{data:'A'}),pick(false,{data:'B'}),pick(true,null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_flag = node.data/)
  assert.equal(runInNewContext(rewritten), '[3,2,0]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('flag = () => result', 'if (root) flag = () => result')), null)
})

test('resource records and counters reset independently on each iteration', () => {
  const input = `
    function read(entries) {
      let total = 0
      for (let i = 0; i < entries.length; i++) {
        var entry = entries[i], sum = entry.label
        if (sum) {
          sum = 0
          for (let j = 0; j < entries.length; j++) {
            var overlap = entries[j]
            overlap.size && ((overlap = overlap.end), (sum += overlap - 1))
          }
          total += sum * 2
        }
      }
      return total
    }
    JSON.stringify(read([{label:'x',size:1,end:6},{label:'',size:2,end:3}]))
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_sum = 0/)
  assert.match(rewritten, /__gea_loop_overlap = overlap.end/)
  assert.equal(runInNewContext(rewritten), '14')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a terminal label can use a constructor var for a normalized node name', () => {
  const input = `
    function Event() { this.kind = 'event' }
    function pick(node, event) {
      var value = Event
      let result = ''
      if (event) result = new value().kind
      match: {
        value = node.name && node.name.toLowerCase()
        if ('select' === value || ('input' === value && node.file)) {
          result += value
          break match
        }
        result += value || '-'
      }
      return result
    }
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([pick({name:'SELECT'},true),pick({name:''},false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = node.name/)
  assert.equal(runInNewContext(rewritten), '["eventselect","-"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return result', 'return result + value')), null)
})

test('a switch can read a target after a callback var is overwritten', () => {
  const input = `
    const fallback = { editable: true }
    function source() { return { editable: false } }
    function callback() { return 1 }
    function pick(hasNode, kind) {
      var value = callback
      let result = value()
      value = hasNode ? source() : fallback
      switch (kind) {
        case 1: result += value.editable ? 2 : 4; break
        default: result += 8
      }
      return result
    }
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([pick(true,1), pick(false,1), pick(false,2)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = hasNode/)
  assert.equal(runInNewContext(rewritten), '[5,3,9]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a labeled Boolean flag is independent of values assigned on both later paths', () => {
  const input = `
    class Constructor {}
    function read(name, choose) {
      var value = Constructor
      let result = 0
      region: {
        value = name === 'enter' || name === 'over'
        if (value && name === 'over') break region
        if (choose || value) {
          result = choose ? 1 : (value = {count:2}) ? value.count : 0
          if (choose) {
            if (((value = {count:3}), value.count === 9)) value = null
          } else result += 1, value = {count:4}
          if (value) result += value.count
        }
      }
      return result
    }
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([read('enter',false), read('over',true), read('exit',true)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = name === 'enter'/)
  assert.match(rewritten, /let __gea_loop_value_;/)
  assert.match(rewritten, /__gea_loop_value_\.count/)
  assert.equal(runInNewContext(rewritten), '[7,0,4]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('else result += 1, value = {count:4}', 'else result += 1')), null)
})

test('a numeric tag check can end before a Boolean var is reused again', () => {
  const input = `
    function read(active, target) {
      var flag = active === true
      let result = flag ? 1 : 0
      if (target && ((flag = target.tag), 5 !== flag && 6 !== flag)) result += 2
      if (active) {
        flag = true
        if (flag) result += 4
      }
      return result
    }
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([read(true,{tag:4}),read(false,{tag:5}),read(false,null)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_flag = target.tag/)
  assert.equal(runInNewContext(rewritten), '[7,0,0]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('flag = true', 'result += 1')), null)
})

test('a constructor can consume an event name before the binding holds its instance', () => {
  const input = `
    class Message { constructor(name) { this.data = name } }
    function read(enabled, later) {
      var value = 'composition'
      let result = ''
      value && enabled && ((value = new Message(value)), (result += value.data))
      if (later) (value = 'next'), (result += value)
      return result
    }
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([read(true,true),read(false,true),read(true,false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_value = new Message\(value\)/)
  assert.equal(runInNewContext(rewritten), '["compositionnext","next","composition"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace("(value = 'next'),", '(result += "-"),')), null)
})

test('a parameter can keep its incoming identity when overwritten with its child', () => {
  const input = `
    function set(node, key, enabled) {
      if (!node) return false
      node = node.style
      if (enabled) node[key] = 'blue'
      return node[key]
    }
    const node = {style:{color:'red'}}
    for (let i = 0; i < 1; i++) {}
    JSON.stringify([set(node,'color',false),set(node,'color',true),node.style.color])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_node = node.style/)
  assert.equal(runInNewContext(rewritten), '["red","blue","blue"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return node[key]', 'return arguments[0]')), null)
})

test('a strict entry parameter keeps its native lifetime before a first property handoff', () => {
  const input = `
    "use strict";
    let order = "";
    function inspect(root) {
      root = root.container;
      order += root.name;
      root = 4;
      return root;
    }
    const root = { get container() { order += "get:"; return { name: "child" }; } };
    JSON.stringify([inspect(root), order]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_root = root.container/)
  assert.match(rewritten, /order \+= __gea_loop_root.name/)
  assert.equal(runInNewContext(rewritten), '[4,"get:child"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('"use strict";', '')), null)
  assert.equal(transform(input.replace('"use strict";', '"use\\x20strict";')), null)
  for (const observer of ['arguments[0]', "eval('root')", '(() => root)()', '{root}.root']) {
    assert.equal(transform(input.replace('return root;', `return ${observer};`)), null)
  }
})

test('a strict property fallback handoff preserves lazy lookup and shared selector identity', () => {
  const input = `
    "use strict";
    let order = "";
    const fallback = { kind: 8 };
    function select(event) {
      event = event.primary || event.secondary || fallback;
      return event.kind === 3 ? event.parent : event;
    }
    const parent = { kind: 5 };
    const entries = [
      { get primary() { order += "a"; return { kind: 3, parent }; }, get secondary() { order += "!"; } },
      { get primary() { order += "b"; }, get secondary() { order += "c"; return null; } }
    ];
    JSON.stringify([select(entries[0]) === parent, select(entries[1]) === fallback, order]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_event = event.primary \|\| event.secondary \|\| fallback/)
  assert.match(rewritten, /return __gea_loop_event.kind === 3 \? __gea_loop_event.parent : __gea_loop_event/)
  assert.equal(runInNewContext(rewritten), '[true,true,"abc"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return event.kind === 3 ? event.parent : event;', 'return arguments[0];')), null)
})

test('a strict conditional member handoff retains the original parameter throughout its guard and Get', () => {
  const input = `
    'use strict';
    const trace = [];
    const fallback = { label: 'fallback' };
    function select(node) {
      node = node && node.owner ? node.owner.view : fallback;
      return node.label;
    }
    const native = { get owner() { trace.push('owner'); return { view: { label: 'view' } }; } };
    JSON.stringify([select(native), select(null), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_node = node && node.owner \? node.owner.view : fallback/)
  assert.match(rewritten, /return __gea_loop_node.label/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace("'use strict';", '')), null)
  assert.equal(transform(input.replace('return node.label;', 'return (() => node.label)();')), null)
})

test('a constructor receives the incoming parameter before the replacement lifetime starts', () => {
  const input = `
    function Root(container) { this.container = container }
    function createRoot(container) {
      container = new Root(container)
      container.ready = true
      return container
    }
    const node = {kind: 'node'}
    const root = createRoot(node)
    JSON.stringify([root.container === node, root.ready])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_container = new Root\(container\)/)
  assert.equal(runInNewContext(rewritten), '[true,true]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const observer of ['arguments[0]', "eval('container')", '(() => container)()', '{container}.container']) {
    assert.equal(transform(input.replace('return container', `return ${observer}`)), null)
  }
})

test('a guarded constructor replacement keeps the incoming parameter separate', () => {
  const input = `
    'use strict';
    const trace = [];
    function Wrapper(event) {
      trace.push(event.id);
      this.original = event;
    }
    function dispatch(queue, event, enabled) {
      trace.push(enabled);
      enabled && ((event = new Wrapper(event)), queue.push({event: event}));
    }
    const queue = [];
    const event = {id: 5};
    dispatch(queue, event, false);
    dispatch(queue, event, true);
    JSON.stringify([trace, queue[0].event.original === event]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /__gea_loop_event = new Wrapper\(event\)/)
  assert.match(rewritten, /queue\.push\(\{event: __gea_loop_event\}\)/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('queue.push({event: event}));', 'queue.push({event: event})); return event;')), null)
  assert.equal(transform(input.replace('queue.push({event: event})', 'queue.push(() => event)')), null)
})

test('a guarded call replacement keeps the incoming parameter separate', () => {
  const input = `
    'use strict';
    const trace = [];
    function release() { trace.push(this.id); }
    function handoff(state, enabled, fail) {
      enabled && (trace.push('before'), fail && (() => { throw Error('early'); })(),
        (state = release.bind(state)), state(), state());
    }
    function nested(state, enabled) {
      if (enabled) {
        enabled && (trace.push('nested'), (state = release.bind(state)), state(), state());
        trace.push('before return');
        return;
      }
      trace.push(state.id);
    }
    const state = {id: 5};
    handoff(state, false, false);
    try { handoff(state, true, true); } catch (error) { trace.push(error.message); }
    handoff(state, true, false);
    nested(state, false);
    nested(state, true);
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.equal(rewritten.match(/__gea_loop_state\w* = release\.bind\(state\)/g)?.length, 2)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))

  const captured = input.replace("trace.push('before')", 'trace.push(() => state)')
  const shared = input.replace('        return;', '        if (state.id) return;')
  const observed = input.replace('state(), state());\n    }', 'state(), state()); return state;\n    }')
  for (const changed of [captured, shared, observed]) {
    assert.equal(transform(changed)?.match(/__gea_loop_state\w* = release\.bind\(state\)/g)?.length, 1)
  }
})

test('a guarded computed fallback keeps the incoming owner and lookup result separate', () => {
  const input = `
    'use strict';
    const trace = [];
    const left = 'left', right = 'right';
    function choose(owner) {
      if ((owner = owner[left] || owner[right])) return owner.value;
      return null;
    }
    const first = {get left() { trace.push('left!'); return {value: 1}; }};
    const second = {
      get left() { trace.push('left'); return undefined; },
      get right() { trace.push('right'); return {value: 2}; }
    };
    JSON.stringify([choose(first), choose(second), choose({}), trace]);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /const __gea_loop_owner = owner\[left\] \|\| owner\[right\]/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return null;', 'return owner;')), null)
  assert.equal(transform(input.replace('return owner.value;', 'return (() => owner.value)();')), null)
})

test('a parameter fallback preserves the original read and short-circuit effects', () => {
  const input = `
    var effects = 0
    function select(doc) {
      doc = doc || (typeof missing === "undefined" ? (++effects, "fallback") : missing)
      return doc
    }
    JSON.stringify([select("present"), effects, select(null), effects])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_doc = doc \|\|/)
  assert.equal(runInNewContext(rewritten), '["present",0,"fallback",1]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
})

test('a factory result starts a fresh range after a flag parameter has been read', () => {
  const input = `
    function Fiber(tag) { this.tag = tag; this.state = null }
    function createFiber(tag) { return new Fiber(tag) }
    function createRoot(flag) {
      const tag = flag ? 3 : 1
      flag = createFiber(tag)
      flag.state = {tag}
      return flag
    }
    JSON.stringify([createRoot(true), createRoot(false)])
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_flag = createFiber\(tag\)/)
  assert.match(rewritten, /__gea_loop_flag\.state = \{tag\}/)
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  assert.equal(transform(input.replace('return flag', 'return (() => flag)()')), null)
  assert.equal(transform(input.replace('return flag', 'return arguments[0]')), null)
})

test('ordinary record factories start fresh parameter lifetimes with original evaluation order', () => {
  const input = `
    'use strict';
    const seen = [];
    function create(tag) { return { tag: (seen.push('allocate'), tag), data: null }; }
    function createForError(error, tag) {
      tag = create(tag);
      tag.data = error;
      return tag;
    }
    function update(container) {
      seen.push(container.kind);
      container = create(1);
      container.data = 'state';
      return container;
    }
    function describe(source) { return source.message; }
    function report(source) {
      source = describe(source);
      source = createForError(source, 2);
      return source;
    }
    JSON.stringify([update({get kind() { seen.push('get'); return 'host'; }}),
      report({get message() { seen.push('message'); return 'error'; }}), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_container\w* = create\(1\)/)
  assert.match(output, /let __gea_loop_source\w* = createForError\(source, 2\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const shadow = input.replace('function createForError(error, tag)', 'function createForError(error, tag, create)')
  assert.doesNotMatch(transform(shadow) ?? shadow, /let __gea_loop_source\w* = createForError/)
  const published = input.replace('tag.data = error;', 'seen.push(tag); tag.data = error;')
  assert.doesNotMatch(transform(published) ?? published, /let __gea_loop_source\w* = createForError/)
  const captured = input.replace('return container;', 'return () => container;')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_container\w* = create\(1\)/)
})

test('a factory can return its constructed binding after initializing and linking its fields', () => {
  const input = `
    "use strict";
    const trace = [];
    function Root(container) { trace.push("allocate"); this.container = container; }
    function createRoot(container, flag) {
      container = new Root(container);
      container.current = {flag};
      container.current.owner = container;
      trace.push("initialized");
      return container;
    }
    function install(container, options) {
      const flag = options.flag;
      options = createRoot(container, flag);
      container.entry = options.current;
      return [options.current.owner.container === container, container.entry.flag, trace];
    }
    JSON.stringify(install({}, {get flag() { trace.push("option"); return 7; }}));
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_options = createRoot\(container, flag\)/)
  assert.equal(runInNewContext(rewritten), '[true,7,["option","allocate","initialized"]]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  for (const change of ['if (flag) return {};', 'container = {};']) {
    const otherResult = transform(input.replace('trace.push("initialized");', change))
    assert.doesNotMatch(otherResult ?? '', /let __gea_loop_options =/)
  }
})

test('a short-circuit member reset keeps each guard and member evaluation in order', () => {
  const input = `
    const trace = [];
    function update(value, enabled) {
      function shouldUpdate() { trace.push("guard"); return enabled; }
      shouldUpdate() && ((value = value.member), (value.label = "changed"), trace.push(value.label));
    }
    const source = {get member() { trace.push("get"); return {label:"original"}; }};
    update(source, false);
    update(source, true);
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value; shouldUpdate\(\) &&/)
  assert.match(rewritten, /__gea_loop_value = value.member/)
  assert.equal(runInNewContext(rewritten), '["guard","guard","get","changed"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const consumed = input.replace('trace.push(value.label));', 'trace.push(value.label)); return value;')
  const observed = input.replace('trace.push(value.label));', 'trace.push(value.label)); return arguments[0];')
  assert.equal(transform(consumed), null)
  assert.equal(transform(observed), null)
})

test('a loop arm keeps its overwritten snapshot separate from the original call result', () => {
  const input = `
    const trace = [];
    function Event(type, prior) { trace.push(type, prior.type); }
    const queued = {get nativeEvent() { trace.push('get'); return {constructor: Event, type: 'click'}; }};
    function replay(queued, blocked) {
      function find() { trace.push('find'); return blocked; }
      for (let attempts=0; attempts<1; attempts++) {
        var target = find();
        if (null === target) {
          target = queued.nativeEvent;
          new target.constructor(target.type, target);
        } else return trace.push(target.type);
        trace.push('advance');
      }
    }
    replay(queued, null);
    replay(queued, {type: 'blocked'});
    JSON.stringify(trace);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_target = queued.nativeEvent/)
  assert.match(output, /new __gea_loop_target.constructor\(__gea_loop_target.type, __gea_loop_target\)/)
  assert.match(output, /else return trace.push\(target.type\)/)
  assert.equal(runInNewContext(output), '["find","get","click","click","advance","find","blocked"]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const change of ['trace.push(target.type);', 'eval("target");', '(() => target.type)();']) {
    const open = input.replace("trace.push('advance');", change)
    assert.doesNotMatch(transform(open) ?? '', /const __gea_loop_target/)
  }
})

test('a guarded local member reset keeps earlier receiver reads and later scalar reads disjoint', () => {
  const input = `
    const trace=[];
    function inspect(owner) {
      var value = owner.lookup && owner.lookup();
      if (value && value.present) {
        trace.push(value.kind);
        value = value.offset;
        trace.push(value + 1);
      }
    }
    inspect({lookup(){trace.push('called');return {present:true,kind:'item',get offset(){trace.push('get');return 7}}}});
    inspect({});
    JSON.stringify(trace);
  `
  const rewritten = transform(input)
  assert.ok(rewritten)
  assert.match(rewritten, /let __gea_loop_value = value.offset/)
  assert.match(rewritten, /trace.push\(__gea_loop_value \+ 1\)/)
  assert.equal(runInNewContext(rewritten), '["called","item","get",8]')
  assert.equal(runInNewContext(rewritten), runInNewContext(input))
  const after = input.replace('trace.push(value + 1);\n      }', 'trace.push(value + 1);\n      }\n      trace.push(value);')
  assert.doesNotMatch(transform(after) ?? after, /__gea_loop_value/)
})

test('a terminal local value transfer leaves earlier parameter reads in the incoming lifetime', () => {
  const input = `
    "use strict";
    const trace = [];
    function update(input) {
      if (!input) return false;
      const tracker = input.tracker;
      if (!tracker) return true;
      const prior = tracker.read();
      const value = input.value;
      input = value;
      return input !== prior ? (tracker.save(input), true) : false;
    }
    const tracked = {
      get tracker() { trace.push('tracker'); return {read(){return 'old'}, save(value){trace.push(value)}} },
      get value() { trace.push('value'); return 'new'; }
    };
    trace.push(update(tracked), update(null));
    JSON.stringify(trace);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_input = value/)
  assert.match(output, /tracker.save\(__gea_loop_input\)/)
  assert.equal(runInNewContext(output), '["tracker","value","new",true,false]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const observation of ['(() => input)();', 'eval("input");', 'void arguments;']) {
    const open = input.replace('const prior = tracker.read();', `const prior = tracker.read(); ${observation}`)
    assert.doesNotMatch(transform(open) ?? open, /__gea_loop_input/)
  }
})

test('a guarded loop cursor has a fresh lifetime after an unconditional member reset', () => {
  const input = `
    const trace = [];
    function queue(root, types) { trace.push(root.label, ...types); }
    function notify(first, prior, transition) {
      if (null !== prior)
        for (var cursor = first; null !== cursor; cursor = cursor.next)
          queue(cursor, prior);
      cursor = transition.types;
      if (null !== cursor) {
        for (let root = first; null !== root; root = root.next)
          queue(root, cursor);
        trace.push(cursor.length, cursor[0]);
      }
    }
    const root = {label: 'root', next: null};
    notify(root, ['old'], { get types() { trace.push('get'); return ['new']; } });
    notify(root, null, { get types() { trace.push('null'); return null; } });
    JSON.stringify(trace);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /queue\(cursor, prior\)/)
  assert.match(output, /let __gea_loop_cursor = transition.types/)
  assert.match(output, /queue\(root, __gea_loop_cursor\)/)
  assert.equal(runInNewContext(output), '["root","old","get","root","new",1,"new","null"]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const body of ['eval("cursor");', '(() => cursor)();']) {
    const observed = input.replace('queue(root, cursor);', `queue(root, cursor); ${body}`)
    assert.doesNotMatch(transform(observed) ?? observed, /__gea_loop_cursor/)
  }
})

test('a nullable array adoption does not reuse an earlier record cursor', () => {
  const input = `
    const trace = [];
    var pending = null;
    function relay(first, types, append) {
      if (types !== null) {
        for (var cursor = first; cursor !== null; cursor = cursor.next)
          trace.push(cursor.label);
        if (append) {
          cursor = pending;
          null === cursor && (cursor = pending = []);
          for (let i=0; i<types.length; i++)
            if (cursor.indexOf(types[i]) < 0) cursor.push(types[i]);
        }
      }
    }
    const root = {label: 'root', next: null};
    relay(root, ['skipped'], false);
    relay(root, ['added'], true);
    const saved = pending;
    relay(root, ['added','later'], true);
    JSON.stringify([trace, saved === pending, saved]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /let __gea_loop_cursor = pending/)
  assert.match(output, /__gea_loop_cursor = pending = \[\]/)
  assert.match(output, /cursor = cursor.next/)
  assert.equal(runInNewContext(output), '[["root","root","root"],true,["added","later"]]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  const exposed = input.replace('cursor = pending = []);', 'cursor = pending = []); (() => cursor)();')
  assert.doesNotMatch(transform(exposed) ?? exposed, /__gea_loop_cursor/)
})

test('a loop member snapshot keeps the later overwritten var separate', () => {
  const input = `
    'use strict';
    const seen = [];
    function record(value) { seen.push(value); }
    function collect(first, keepTail) {
      for (var cursor = first, slot; cursor !== null; cursor = cursor.next) {
        var node = cursor;
        slot = node.value;
        slot === null || record(slot);
      }
      if (keepTail) {
        slot = { label: 'tail' };
        record(slot);
      }
    }
    const last = { get value() { seen.push('get'); return 3; }, next: null };
    collect({ value: null, next: last }, true);
    collect(null, false);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_slot = node\.value/)
  assert.match(output, /__gea_loop_slot === null \|\| record\(__gea_loop_slot\)/)
  assert.match(output, /slot = \{ label: 'tail' \}/)
  assert.equal(runInNewContext(output), '["get",3,{"label":"tail"}]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const exposed of [
    input.replace('record(slot);', 'record(slot); (() => slot)();'),
    input.replace('if (keepTail)', 'record(slot); if (keepTail)'),
    input.replace('slot === null', 'eval("slot"); slot === null')
  ])
    assert.doesNotMatch(transform(exposed) ?? exposed, /__gea_loop_slot/)
})

test('two member reads keep an original alias separate from its overwritten role', () => {
  const input = `
    'use strict';
    const trace = [];
    function consume(owner) {
      var alias = owner, saved = alias.value;
      alias = alias.tag;
      return [saved, alias];
    }
    const owner = {
      get value() { trace.push('value'); return { count: 4 }; },
      get tag() { trace.push('tag'); return 3; }
    };
    JSON.stringify([consume(owner), trace]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /var alias; const __gea_loop_alias = owner; var .*saved = __gea_loop_alias\.value/)
  assert.match(output, /alias = __gea_loop_alias\.tag/)
  assert.equal(runInNewContext(output), '[[{"count":4},3],["value","tag"]]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  const separate = input.replace(', saved =', '; const saved =')
  assert.match(transform(separate) ?? '', /const saved = __gea_loop_alias\.value/)
  const grouped = input
    .replace('saved = alias.value;', 'saved = alias.value, other = alias.other;')
    .replace('return [saved, alias];', 'return [saved, other, alias];')
    .replace('get tag()', "get other() { trace.push('other'); return 2; }, get tag()")
  const groupedOutput = transform(grouped)
  assert.ok(groupedOutput)
  assert.match(groupedOutput, /saved = __gea_loop_alias\.value, other = __gea_loop_alias\.other/)
  assert.equal(runInNewContext(groupedOutput), runInNewContext(grouped))
  for (const exposed of [
    input.replace('alias = alias.tag;', '(() => alias)(); alias = alias.tag;'),
    input.replace('alias = alias.tag;', 'eval("alias"); alias = alias.tag;'),
    input.replace('var alias = owner, saved = alias.value;', 'try { var alias = owner, saved = alias.value; } catch { trace.push(alias); }')
  ])
    assert.doesNotMatch(transform(exposed) ?? exposed, /__gea_loop_alias/)
})

test('a loop traversal cell is separate from its later overwritten string role', () => {
  const input = `
    'use strict';
    const seen = [];
    function collect(first, writeTail) {
      for (var peer = first, saved; null !== peer;) {
        saved = peer.value;
        seen.push(saved);
        peer = peer.next;
      }
      if (writeTail) { peer = 'tail'; seen.push(peer); }
    }
    collect({value: 1, next: {get value() { seen.push('get'); return 2; }, next: null}}, true);
    collect(null, false);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /var peer, saved; for \(let __gea_loop_peer = first/)
  assert.match(output, /__gea_loop_peer = __gea_loop_peer\.next/)
  assert.match(output, /peer = 'tail'; seen.push\(peer\)/)
  assert.equal(runInNewContext(output), '[1,"get",2,"tail"]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const exposed of [
    input.replace('if (writeTail)', 'seen.push(peer); if (writeTail)'),
    input.replace('saved = peer.value;', 'seen.push(() => peer); saved = peer.value;'),
    input.replace('saved = peer.value;', 'eval("peer"); saved = peer.value;')
  ])
    assert.doesNotMatch(transform(exposed) ?? exposed, /__gea_loop_peer/)
})

test('a guarded for-in value has independent storage from earlier scratch roles', () => {
  const input = `
    'use strict';
    const seen = [];
    function consume(key, value) { seen.push([key, typeof value === 'function' ? value() : value]); }
    function install(tag, props) {
      switch (tag) {
        case 'img': var scratch = !1, key; scratch = !0; return;
        case 'input': for (scratch in props) consume('key', scratch); return;
      }
      for (key in props)
        props.hasOwnProperty(key) && ((scratch = props[key]), null != scratch && consume(key, scratch));
    }
    const props = Object.create({ inherited: 'not visited' });
    Object.defineProperty(props, 'children', { enumerable: true, get() { seen.push('get'); return 'Count: 0'; } });
    props.onClick = () => 'clicked';
    install('button', props);
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /if \(props\.hasOwnProperty\(key\)\) \{ const __gea_loop_scratch = props\[key\]/)
  assert.equal(runInNewContext(output), '["get",["children","Count: 0"],["onClick","clicked"]]')
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const exposed of [
    input.replace('consume(key, scratch));', 'consume(key, scratch)); consume("tail", scratch);'),
    input.replace('switch (tag)', '(() => scratch)(); switch (tag)'),
    input.replace('switch (tag)', 'eval("scratch"); switch (tag)')
  ])
    assert.doesNotMatch(transform(exposed) ?? exposed, /const __gea_loop_scratch/)
})

test('a terminal discriminator branch keeps its native payload in a separate snapshot', () => {
  const input = `
    'use strict';
    const seen = [];
    function place(node, before, parent) {
      var tag = node.tag;
      if (5 === tag || 6 === tag)
        (tag = node.payload),
        before ? parent.insert(tag, before) : parent.append(tag);
      else
        for (let i = 0; i < 1; i++) seen.push(tag);
    }
    const parent = {
      insert(value, before) { seen.push(value, before); },
      append(value) { seen.push(value); }
    };
    place({tag: 5, get payload() { seen.push('get'); return 'new'; }}, 'before', parent);
    place({tag: 6, get payload() { seen.push('get'); return 'append'; }}, null, parent);
    place({tag: 7, get payload() { throw Error('unentered'); }}, null, parent);
    try { place({tag: 5, get payload() { throw Error('abrupt'); }}, null, parent); }
    catch (error) { seen.push(error.message); }
    JSON.stringify(seen);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_tag = node\.payload/)
  assert.match(output, /parent\.insert\(__gea_loop_tag, before\)/)
  assert.match(output, /parent\.append\(__gea_loop_tag\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  assert.equal(runInNewContext(output), '["get","new","before","get","append",7,"abrupt"]')
  const escaped = input.replace('var tag = node.tag;', 'var tag = node.tag; parent.read = () => tag;')
  assert.doesNotMatch(transform(escaped) ?? '', /const __gea_loop_tag/)
})

test('a terminal record replacement preserves effect order and the prior parameter branch', () => {
  const input = `
    'use strict';
    const effects = [];
    function make(previous, value, observe) {
      if (previous === null)
        return ((previous = {value: value}), effects.push(value), previous);
      return previous;
    }
    const existing = {value: 13};
    const result = make(null, 7, () => undefined);
    JSON.stringify([result.value, make(existing, 9, () => undefined) === existing, effects]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.ok(output.includes('const __gea_loop_previous = {value: value}'))
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const body of [
    input.replace('effects.push(value)', 'observe(previous)'),
    input
      .replace('if (previous === null)', 'const read = () => previous; if (previous === null)')
      .replace('effects.push(value)', 'effects.push(read().value)'),
    input.replace('effects.push(value)', 'effects.push(eval("previous.value"))')
  ]) {
    assert.equal(transform(body)?.includes('const __gea_loop_previous') ?? false, false)
  }
})

test('a guarded queue cursor can give way to a fresh reducer state lifetime', () => {
  const input = `
    'use strict';
    function update(hook, queue, reduce) {
      let entry = hook.baseQueue, pending = queue.pending;
      if (null !== pending) {
        entry = pending;
        queue.pending = null;
      }
      pending = hook.baseState;
      if (null === entry) hook.state = pending;
      else {
        do {
          pending = entry.hasEagerState ? entry.eagerState : reduce(pending, entry.action);
          entry = entry.next;
        } while (null !== entry);
        hook.state = pending;
      }
      return pending;
    }
    const seen = [];
    function run(pending) {
      const hook = {
        baseQueue: null,
        get baseState() { seen.push('state'); return 3 }
      };
      const queue = {
        get pending() { seen.push('pending'); return pending },
        set pending(value) { seen.push(value) }
      };
      return update(hook, queue, (state, action) => { seen.push('reduce'); return state + action });
    }
    JSON.stringify([run(null), run({ hasEagerState: true, eagerState: 7, next: {
      hasEagerState: false, action: 2, next: null
    }}), seen])
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_pending = hook\.baseState/)
  assert.match(output, /entry = pending;/)
  assert.match(output, /reduce\(__gea_loop_pending, entry\.action\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))

  for (const blocked of [
    input.replace('entry = pending;', 'entry = pending; queue.read = () => pending;'),
    input.replace('entry = entry.next;', 'entry = entry.next; pending = readForeignState();')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /let __gea_loop_pending = hook\.baseState/)
})

test('a linked field swap keeps its original snapshot separate from the later state seed', () => {
  const input = `
    function merge(left, right, state) {
      if (left !== null) {
        var saved = left.next;
        left.next = right.next;
        right.next = saved;
      }
      if (state !== null) {
        var initial = (saved = null);
        saved = state;
        return [initial, saved];
      }
      return [];
    }
    const seen = [];
    function link(value) {
      return {
        get next() { seen.push(['get', value]); return value },
        set next(next) { seen.push(['set', next]); value = next }
      };
    }
    JSON.stringify([merge(link(1), link(2), 8), merge(null, link(3), 9), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /var saved; const __gea_loop_saved = left\.next/)
  assert.match(output, /right\.next = __gea_loop_saved/)
  assert.match(output, /var initial = \(saved = null\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace('return [initial, saved];', 'return [initial, () => saved];'),
    input.replace('return [];', 'return [saved];')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_saved = left\.next/)
})

test('a guarded reducer action stays separate from the loop lane', () => {
  const input = `
    function apply(update, state, debug, reduce) {
      const skipped = [];
      do {
        var lane = update.lane & 7;
        if (lane !== 0) {
          lane = update.action;
          debug && reduce(state, lane);
          state = update.hasEagerState ? update.eagerState : reduce(state, lane);
        } else skipped.push(lane);
        update = update.next;
      } while (update !== null);
      return [state, skipped];
    }
    const seen = [];
    const tail = { lane: 0, next: null };
    const first = {
      lane: 3, next: tail,
      get action() { seen.push('action'); return 'x' },
      get hasEagerState() { seen.push('has'); return false }
    };
    const eager = {
      lane: 2, next: first,
      get action() { seen.push('eager action'); return 'q' },
      get hasEagerState() { seen.push('eager has'); return true },
      get eagerState() { seen.push('eager state'); return 'e' }
    };
    const reduce = (state, action) => { seen.push(action); return state + action };
    JSON.stringify([apply(eager, '', true, reduce), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_lane = update\.action/)
  assert.match(output, /skipped.push\(lane\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace('update = update.next;', 'skipped.push(lane); update = update.next;'),
    input.replace('debug && reduce(state, lane);', 'debug && reduce(state, lane); skipped.push(() => lane);')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_lane = update\.action/)
})

test('a terminal task store keeps a scheduling result separate from the numeric input', () => {
  const input = `
    function launch(root, schedule, enabled) {
      var pending = root.pending;
      if (enabled) {
        switch (pending) {
          case 0: pending = 3; break;
          default: pending = 5;
        }
        pending = schedule(pending, root.work);
        root.priority = 2;
        root.task = pending;
        return true;
      }
      return false;
    }
    const seen = [];
    const task = { id: 8 };
    const root = {
      get pending() { seen.push('pending'); return 0 },
      get work() { seen.push('work'); return 11 },
      set priority(value) { seen.push(value) },
      set task(value) { seen.push(value === task) }
    };
    const schedule = (priority, work) => { seen.push(priority, work); return task; };
    JSON.stringify([launch(root, schedule, true), launch(root, schedule, false), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_pending = schedule\(pending, root\.work\)/)
  assert.match(output, /root\.task = __gea_loop_pending/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace('var pending = root.pending;', 'var pending = root.pending; root.read = () => pending;'),
    input.replace('return true;', 'return pending;')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_pending = schedule/)
})

test('a direct call result has a new lifetime through its terminal field initialization', () => {
  const input = `
    "use strict";
    const seen = [];
    function build(source, payload) {
      seen.push(source, payload);
      return {
        set index(value) { seen.push(value); },
        set sibling(value) { seen.push(value); }
      };
    }
    function prepare(work, payload) {
      work = build(work, payload);
      work.index = 0;
      work.sibling = null;
      return work;
    }
    JSON.stringify([prepare('source', 'payload'), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_work = build\(work, payload\)/)
  assert.match(output, /__gea_loop_work\.sibling = null/)
  assert.match(output, /return __gea_loop_work/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace('work = build(work, payload);', 'work = build(work, () => work);'),
    input.replace('function prepare(work, payload)', 'function prepare(work, payload, build)'),
    input.replace('work = build(work, payload);', 'work = build(work, arguments[1]);')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_work = build/)
})

test('a returned task record retains the old priority during initialization', () => {
  const input = `
    'use strict';
    function allocate(priority, run, pending) {
      switch (priority) {
        case 2: pending.push('urgent'); break;
        default: pending.push('regular');
      }
      priority = { priority: priority, run: run, order: pending.length };
      pending.push(priority);
      return priority;
    }
    const queue = [];
    const result = allocate(2, () => 'ran', queue);
    JSON.stringify([result === queue[1], result.priority, result.order, result.run()]);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_priority = \{ priority: priority/)
  assert.match(output, /return __gea_loop_priority/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace("'use strict';", ''),
    input.replace('pending.push(priority);', 'pending.push(() => priority);'),
    input.replace('pending.push(priority);', 'priority = pending[0];'),
    input.replace('pending.push(priority);', 'pending.push(arguments[0]);')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_priority/)
})

test('a guarded scheduling result does not replace the input captured in an earlier record', () => {
  const input = `
    'use strict';
    const seen = [];
    function enqueue(update, flag) {
      seen.push(update.action);
      if (flag === 2) throw Error('abort');
      return flag === 1 ? {tag: update.action} : null;
    }
    function apply(action, immediate, flag) {
      const update = {action: action};
      if (immediate) seen.push(update.action);
      else {
        if (flag) { try { seen.push(action); } catch (error) {} }
        action = enqueue(update, flag);
        if (null !== action) return (seen.push(action), true);
      }
      return false;
    }
    try { apply(9, false, 2); } catch (error) { seen.push(error.message); }
    JSON.stringify([apply(7, true, 0), apply(3, false, 0), apply(5, false, 1), seen]);
  `
  const output = transform(input) ?? input
  assert.match(output, /let __gea_loop_action = enqueue\(update, flag\)/)
  assert.match(output, /action: action/)
  assert.match(output, /null !== __gea_loop_action/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace('return false;', 'return action;'),
    input.replace('{action: action}', '{action: action, read: () => action}'),
    input.replace('{action: action}', '{action: action, args: arguments}'),
    input.replace('{action: action}', '{action: action, local: eval("action")}'),
    input.replace('{action: action}', '{action: 0}'),
    input.replace("'use strict';", ''),
    input
      .replace('else {', 'else { try {')
      .replace('\n      }\n      return false;', '\n      } finally { seen.push(action); } }\n      return false;')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /let __gea_loop_action = enqueue/)
})

test('a self member snapshot keeps the branch payload separate from later overwrites', () => {
  const input = `
    'use strict';
    const seen = [];
    function inspect(owner, notify, reset) {
      if (owner) {
        var current = owner;
        seen.push(current.kind);
        current = current.payload;
        if (notify) {
          try { seen.push(current, current.name); } catch (error) {}
        }
        if (reset) {
          current = 'replacement';
          try { seen.push('reset'); } finally { seen.push(current); }
        }
      }
    }
    const owner = {kind: 'owner', get payload() { seen.push('get'); return {name: 'payload'}; }};
    inspect(owner, true, true);
    inspect(owner, false, false);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_current = current\.payload/)
  assert.match(output, /seen\.push\(__gea_loop_current, __gea_loop_current\.name\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('if (reset) {', 'seen.push(current); if (reset) {')
  assert.doesNotMatch(transform(observed) ?? observed, /const __gea_loop_current = current\.payload/)
})

test('nested switch loops separate consecutive numeric lifetimes after an object read', () => {
  const input = `
    'use strict';
    const seen = [];
    function inspect(kind, values) {
      var cursor = {kind};
      selection: switch (cursor.kind) {
        case "scan":
          if (values) {
            for (cursor = 0; cursor < values.length; cursor++) seen.push(values[cursor]);
            for (cursor = 0; cursor < values.length; cursor++) seen.push(cursor);
          }
          break selection;
        case "other":
          (cursor = {kind: 'other'}), seen.push(cursor.kind);
      }
    }
    inspect('scan', [3, 5]);
    inspect('scan', []);
    inspect('other', []);
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /for \(let __gea_loop_cursor = 0; __gea_loop_cursor < values.length; __gea_loop_cursor\+\+\)/)
  assert.match(output, /for \(let __gea_loop_cursor_ = 0; __gea_loop_cursor_ < values.length; __gea_loop_cursor_\+\+\)/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const observed = input.replace('break selection;', 'seen.push(cursor); break selection;')
  assert.doesNotMatch(transform(observed) ?? observed, /let __gea_loop_cursor/)
})

test('a labeled receiver choice starts a new lifetime after an unrelated dispatch value', () => {
  const input = `
    'use strict';
    const seen = [];
    const fallback = { get name() { seen.push('fallback'); return 'fallback'; } };
    function targetOf(input) {
      seen.push('select');
      if (input.abort) throw Error('abrupt');
      return input;
    }
    function inspect(owner) { seen.push(owner.name); return owner.skip; }
    function dispatch(input) {
      var selected = seen.push('initial');
      seen.push(selected);
      region: {
        selected = input ? targetOf(input) : fallback;
        const name = selected.name;
        if (inspect(selected)) break region;
        seen.push(name);
      }
      seen.push('after');
    }
    try { dispatch({abort: true}); } catch (error) { seen.push(error.message); }
    dispatch(null);
    dispatch({name: 'skip', skip: true});
    dispatch({name: 'take'});
    JSON.stringify(seen);
  `
  const output = transform(input) ?? input
  assert.match(output, /const __gea_loop_selected = input \? targetOf\(input\) : fallback/)
  assert.match(output, /inspect\(__gea_loop_selected\)\) break region/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  for (const blocked of [
    input.replace("seen.push('after');", 'seen.push(selected);'),
    input.replace('seen.push(selected);', 'seen.push(() => selected);'),
    input.replace('seen.push(selected);', 'seen.push(eval("selected"));'),
    input.replace('const name = selected.name;', 'const name = selected.name; selected = fallback;'),
    input.replace('targetOf(input) : fallback', 'targetOf(arguments[0]) : fallback')
  ])
    assert.doesNotMatch(transform(blocked) ?? blocked, /const __gea_loop_selected/)
})

test('terminal switch arms separate a for-in key from a separately reset scratch cell', () => {
  const input = `
    function inspect(kind, values) {
      switch (kind) {
        case 'flag':
          var cursor = true;
          return cursor;
        case 'keys':
          const keys = [];
          for (cursor in values) keys.push(cursor);
          return keys;
        case 'payload':
          var mirror;
          mirror = cursor = null;
          if ('name' in values) cursor = values.name;
          return [cursor, mirror];
      }
    }
    JSON.stringify([inspect('flag', {}), inspect('keys', {}), inspect('keys', {x: 1}),
      inspect('payload', {}), inspect('payload', {name: 2})]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /for \(let __gea_loop_cursor in values\)/)
  assert.match(output, /let __gea_loop_cursor_+ = null; mirror = __gea_loop_cursor_+ = null/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const captured = input.replace('switch (kind)', 'const read = () => cursor; switch (kind)')
  assert.doesNotMatch(transform(captured) ?? captured, /let __gea_loop_cursor/)
  const observed = input.replace('mirror = cursor = null;', 'try { mirror = cursor = null; } finally { console.log(cursor); }')
  assert.doesNotMatch(transform(observed) ?? observed, /mirror = __gea_loop_cursor/)
})

test('a guarded collection call has independent storage from its earlier event name', () => {
  const input = `
    function collect(enabled, size) {
      var role = 'compose';
      const result = [role];
      function getRows() { return size ? [7] : []; }
      if (enabled)
        (role = getRows(), 0 < role.length && result.push({ rows: role }));
      return result;
    }
    JSON.stringify([collect(false, 1), collect(true, 0), collect(true, 1)]);
  `
  const output = transform(input)
  assert.ok(output)
  assert.match(output, /const __gea_loop_role = getRows\(\);/)
  assert.match(output, /rows: __gea_loop_role/)
  assert.equal(runInNewContext(output), runInNewContext(input))
  const unwrapped = input.replace(
    '(role = getRows(), 0 < role.length && result.push({ rows: role }));',
    '(role = getRows()), 0 < role.length && result.push({ rows: role })'
  )
  const unwrappedOutput = transform(unwrapped)
  assert.ok(unwrappedOutput)
  assert.equal(runInNewContext(unwrappedOutput), runInNewContext(unwrapped))
  const later = input.replace('return result;', 'result.push(role); return result;')
  assert.doesNotMatch(transform(later) ?? later, /const __gea_loop_role =/)
  const capture = input.replace('const result = [role];', 'const result = [role]; const observe = () => role;')
  assert.doesNotMatch(transform(capture) ?? capture, /const __gea_loop_role =/)
})

test('a plugin package adaptation sees the library text a live-range split would rename', async () => {
  const { sourceTransformsFor } = await import('../compiler.js')
  const shipped = '\t\toptions = Object.assign( { depth: 1 }, options );'
  const library = `export class Target {\n\tconstructor( width = 1, options = {} ) {\n${shipped}\n\t\tthis.depth = options.depth;\n\t}\n}\n`
  assert.notEqual(transform(library), null, 'the split must claim this reassigned parameter for the order to matter')
  const seen: string[] = []
  const plugin = {
    transformSource: ({ text }: { readonly fileName: string; readonly text: string }) => {
      seen.push(text)
      return text.includes(shipped) ? text.replace(shipped, `${shipped} // adapted`) : null
    },
    capabilities: { absentGlobals: new Set<string>(), ambientTypeRealizations: new Map() }
  } as unknown as Parameters<typeof sourceTransformsFor>[0][number]
  let text = library
  for (const one of sourceTransformsFor([plugin], [])) {
    const output = one({ fileName: '/pkg/three/src/core/Target.js', text })
    if (typeof output === 'string') text = output
  }
  assert.ok(seen.some((input) => input.includes(shipped)))
  assert.match(text, /\/\/ adapted/)
})
