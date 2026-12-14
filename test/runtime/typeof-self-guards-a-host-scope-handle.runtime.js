//! expect: scope object present

// three's WebGLRenderer asks `typeof self !== 'undefined'` before it hands
// its animation loop a context. The host defines `self` as a constant (its
// worker-scope value, `gea::host::workers::self()`), which is never absent,
// so `typeof` answers "object" from the host's own statement. The read itself
// is a host value with no undefined state and must not be asked for one.
let hosted = 'absent'
if (typeof self !== 'undefined') hosted = 'present'
console.log('scope', typeof self, hosted)
