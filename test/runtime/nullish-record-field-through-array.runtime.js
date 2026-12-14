// @ts-nocheck

export {}

function emptyHook() {
  const hook = { memoizedState: null, baseState: null, queue: null }
  return hook
}

function initializedHook(initialState) {
  const hook = emptyHook()
  hook.memoizedState = hook.baseState = initialState
  hook.queue = { pending: null, lastRenderedState: initialState }
  return hook
}

const hooks = [initializedHook(7), emptyHook()]
for (const hook of hooks) {
  if (hook.queue !== null) console.log(hook.queue.lastRenderedState)
  else console.log(hook.memoizedState === null)
}
for (let index = 0; index < hooks.length; index++) {
  const hook = hooks[index]
  if (hook.queue !== null) console.log(hook.queue.lastRenderedState)
  else console.log(hook.memoizedState === null)
}

//! expect: 7
//! expect: true
//! expect: 7
//! expect: true
