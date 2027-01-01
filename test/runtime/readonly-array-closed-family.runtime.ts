//! expect: true true
export {}
class Mesh {
  visible = true
}
class Actor {
  rig = new Mesh()
  head = new Mesh()
  name = 'actor'
}
interface PortraitActor {
  rig: Mesh
  head: Mesh
}
function crowdShadow() {
  return {
    gather(actors: readonly PortraitActor[], all = false) {
      for (const { rig, head } of actors) if (rig.visible && head.visible) return true
      return false
    }
  }
}
function headsNear(actors: readonly PortraitActor[]) {
  const result: PortraitActor[] = []
  for (const actor of actors) result.push(actor)
  return result
}
class Focus {
  head(actors: readonly PortraitActor[]) {
    return headsNear(actors)[0]
  }
}
function near() {
  const focus = new Focus()
  function portrait(actors: readonly PortraitActor[]) {
    return focus.head(actors)
  }
  const crowd = crowdShadow()
  function plainPeople(actors: readonly PortraitActor[], warming: boolean) {
    return crowd.gather(actors, warming)
  }
  return {
    crowd,
    update(actors: readonly PortraitActor[], plain = false) {
      if (plain) return plainPeople(actors, false)
      const best = portrait(actors)
      const first = actors.find((a) => a.rig.visible && a.head.visible)
      return !!best && !!first && crowd.gather(actors, true)
    }
  }
}
function far(): ReturnType<typeof near> {
  const crowd = crowdShadow()
  return {
    crowd,
    update(actors: readonly PortraitActor[], plain = false) {
      return crowd.gather(actors, plain)
    }
  }
}
class Renderer {
  declare closeup: ReturnType<typeof near>
  rigs: Actor[] = []
  constructor(gpu = false) {
    this.closeup = gpu ? far() : near()
    this.rigs.push(new Actor())
  }
  run() {
    return this.closeup.update(this.rigs)
  }
}
console.log(new Renderer().run(), new Renderer(true).run())
