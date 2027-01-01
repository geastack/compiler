//! expect: false
//! emitted-has: const auto& gea_read_receiver) { return (gea_read_receiver->gea_present_data
//! emitted-has: (*gea::host::presentOrUndefined(
//! emitted-lacks: const auto& gea_read_receiver = ((*gea::host::presentOrUndefined(
// A checked payload can be a reference into the temporary returned by
// another field read. Keep its owner alive until the outer read completes.
export {}

interface Pixels {
  depth?: number
}

class TextureSource {
  data?: Pixels | null

  constructor(data: Pixels | null) {
    this.data = data
  }
}

class Texture {
  source?: TextureSource
  isArrayTexture: boolean

  constructor() {
    this.source = new TextureSource(null)
    const stored = this.source.data
    this.isArrayTexture = stored !== null && stored !== undefined && stored.depth !== undefined && stored.depth > 1
  }
}

console.log(new Texture().isArrayTexture)
