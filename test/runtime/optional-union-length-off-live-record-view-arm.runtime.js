//! expect: cube 6 width=32|flat throws blank throws|empty 0 width=16|seen 32,8,4,-2

// three's PMREMGenerator, as the native WebGL adaptation rewrites it:
//
//   _fromTexture( texture, renderTarget ) {
//     const cubeImages = texture.image;
//     if ( ! Array.isArray( cubeImages ) ) throw new Error( ... );
//     if ( cubeImages.length > 0 ) { ... }
//
// `texture` is a typed `Surface`, but `image` is an accessor over
// `this.source.data`, which the checker sees as `any`; its census carrier is
// `ImageRecord | ImageRecord[] | null`, so the local takes that carrier from
// its one write. The image record also reaches a callback that is called
// through `any` with an object of another layout and later patched to write
// through it, which makes it a live native view: every fixed-key read of it
// needs a receipt. The local's reads ignored the `Array.isArray` guard and
// asked `cubeImages.length` of the whole stored union, null and record arm
// included, and certification refused it ("a live native view has no exact
// allocation/slot conversion receipt for this property operation"). After the
// guard the read sees only the array, which answers `length` natively.
//
// Verified against Node: prints the line above.

/** @typedef {{ width: number, height: number }} ImageRecord */

/** @param {number} width @return {ImageRecord} */
const picture = (width) => ({ width, height: width })

class Source {
  constructor(data) {
    this.data = data
  }
}

class Surface {
  constructor(image) {
    this.source = new Source(image)
    this.mapping = 301
  }

  get image() {
    return this.source.data
  }

  set image(value) {
    this.source.data = value
  }
}

/** @type {number[]} */
const seen = []
class Inspector {
  constructor() {
    /** @type {(image: ImageRecord) => void} */
    this.onImage = (image) => {
      seen.push(image.width)
    }
  }
}
function inspectThroughAny(inspector) {
  inspector.onImage({ width: 4, height: 4, depth: 1 })
}
function patchInspector(inspector) {
  inspector.onImage = (image) => {
    image.height = image.width
    seen.push(-image.width)
  }
}
const steps = [inspectThroughAny, patchInspector]
const inspector = new Inspector()

class Generator {
  constructor() {
    this.size = 0
  }

  /** @param {Surface} texture */
  _fromTexture(texture) {
    if (texture.mapping === 301 || texture.mapping === 302) {
      const cubeImages = texture.image
      if (!Array.isArray(cubeImages)) throw new Error('cube surface requires image records')
      let imageWidth = 16
      if (cubeImages.length > 0) {
        const firstImage = cubeImages[0]
        const firstImageWidth = firstImage.width
        if (typeof firstImageWidth === 'number') imageWidth = firstImageWidth
      }
      this.size = imageWidth
      return String(cubeImages.length) + ' width=' + String(imageWidth)
    }
    return 'flat'
  }
}

const generator = new Generator()

/** @type {ImageRecord[]} */
const faces = []
const face = picture(32)
for (let i = 0; i < 6; i++) faces.push(i === 0 ? face : picture(32))
const cube = new Surface(faces)
inspector.onImage(face)

const flatImage = picture(8)
const flat = new Surface(flatImage)
inspector.onImage(flatImage)
for (const step of steps) step(inspector)
inspector.onImage(picture(2))

const empty = new Surface(picture(1))
/** @type {ImageRecord[]} */
const none = []
empty.image = none

let flatText = 'flat ok'
try {
  generator._fromTexture(flat)
} catch {
  flatText = 'flat throws'
}
try {
  generator._fromTexture(new Surface(null))
  flatText += ' blank ok'
} catch {
  flatText += ' blank throws'
}
console.log('cube ' + generator._fromTexture(cube) + '|' + flatText + '|empty ' + generator._fromTexture(empty) + '|seen ' + seen.join(','))
