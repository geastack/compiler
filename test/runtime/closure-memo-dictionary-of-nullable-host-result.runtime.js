//! stated-module-set
//! expect: size 2
//! expect: init 2
//! expect: has true false
//! expect: get ext missing

// Every object literal walks as one group, represented by the first one the
// compiler meets -- this one, not the extensions object below.
function Options() {
  return { size: 2 }
}
// @ts-ignore -- `new` on a factory that returns an object, as three does.
const options = new Options()
console.log('size', options.size)

class Extension {
  constructor() {
    this.kind = 'ext'
  }
}

class Context {
  constructor() {
    this.asked = 0
  }
  /** @param {string} name @return {Extension | null} */
  getExtension(name) {
    this.asked++
    if (name === 'a' || name === 'b') return new Extension()
    return null
  }
}

function Extensions(gl) {
  const cache = {}

  function getExtension(name) {
    if (cache[name] !== undefined) {
      return cache[name]
    }
    const extension = gl.getExtension(name)
    cache[name] = extension
    return extension
  }

  return {
    has: function (name) {
      return getExtension(name) !== null
    },
    init: function () {
      getExtension('a')
      getExtension('b')
    },
    get: function (name) {
      const extension = getExtension(name)
      return extension
    }
  }
}

// three's WebGLRenderer: an uninitialized `let` in the constructor, filled by
// a nested function that constructs the extensions object and calls into it,
// then read by the renderer's own closures.
class Renderer {
  constructor() {
    const gl = new Context()
    let extensions
    function initContext() {
      // @ts-ignore -- three constructs its WebGL helpers with `new` on a factory.
      extensions = new Extensions(gl)
      extensions.init()
    }
    initContext()
    this.gl = gl
    /** @param {string} name */
    this.has = function (name) {
      return extensions.has(name)
    }
    /** @param {string} name */
    this.kindOf = function (name) {
      const extension = extensions.get(name)
      return extension === null ? 'missing' : extension.kind
    }
  }
}

const renderer = new Renderer()
console.log('init', renderer.gl.asked)
console.log('has', renderer.has('a'), renderer.has('z'))
console.log('get', renderer.kindOf('b'), renderer.kindOf('z'))

export {}
