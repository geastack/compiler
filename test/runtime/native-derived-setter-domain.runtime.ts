// The virtual root accepts only descriptors. Compressed accepts arrays as
// well and the overriding cube setter must receive the original array.
interface Descriptor {
  data: number[] | null
  width: number
  height: number
}
interface Face {
  width: number
  height: number
}
class Texture {
  data: Descriptor | null = null
  get image(): Descriptor | null {
    return this.data
  }
  set image(value: Descriptor | null) {
    this.data = value
  }
}
class Compressed extends Texture {
  faces: Face[] | null = null
  constructor() {
    super()
    this.image = { data: null, width: 4, height: 2 }
  }
  override get image(): Descriptor | null {
    return this.data
  }
  override set image(value: Descriptor | Face[] | null) {
    this.store(value)
  }
  protected store(value: Descriptor | Face[] | null): void {
    if (Array.isArray(value)) {
      this.faces = value
      this.data = { data: null, width: 0, height: 0 }
    } else {
      this.faces = null
      this.data = value
    }
  }
}
class Cube extends Compressed {
  constructor(images?: Face[]) {
    super()
    if (images !== undefined) this.image = images
  }
  override get image(): Descriptor | null {
    return this.data
  }
  override set image(value: Descriptor | Face[] | null) {
    console.log(Array.isArray(value) ? 'cube faces' : 'cube descriptor')
    this.store(value)
  }
}
function load(texture: Compressed, images: Face[]): void {
  texture.image = images
}
const faces = [{ width: 1, height: 2 }]
const cube = new Cube(faces)
console.log(cube.faces === faces)
load(cube, faces)
const plain = new Compressed()
load(plain, faces)
console.log(plain.faces === faces)

class Inherited extends Cube {}
const inherited = new Inherited()
load(inherited, faces)
console.log(inherited.faces === faces)
function setBase(texture: Texture): void {
  texture.image = { data: null, width: 7, height: 3 }
}
setBase(cube)
console.log(cube.faces === null, cube.image?.width, Object.hasOwn(cube, 'image'))
setBase(new Texture())

//! expect: cube descriptor
//! expect: cube faces
//! expect: true
//! expect: cube faces
//! expect: true
//! expect: cube descriptor
//! expect: cube faces
//! expect: true
//! expect: cube descriptor
//! expect: true 7 false
