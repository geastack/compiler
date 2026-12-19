// gea-threejs Node.ts declares `isGlobal( builder: NodeBuilder ): boolean;
// isGlobal(): boolean { ... }`: the root body takes no parameter, while its
// overrides read the builder every call passes. The virtual slot took the
// root's empty convention, so an override's parameter had to be filled with
// an undefined a class reference cannot hold, the family was refused, and
// every call on a base-typed receiver refused with it. The slot now carries
// the parameters the root leaves out; the root's body ignores them.
class Builder {
  constructor(
    public global: boolean,
    public label: string
  ) {}
}
class Node {
  isGlobal(builder: Builder): boolean
  isGlobal(): boolean {
    return false
  }
  describe(builder: Builder, depth: number): string
  describe(): string {
    return 'node'
  }
}
class Uniform extends Node {
  override isGlobal(builder: Builder): boolean {
    return builder.global
  }
}
class Varying extends Node {
  override describe(builder: Builder, depth: number): string {
    return builder.label + ':' + depth
  }
}
const nodes: Node[] = [new Node(), new Uniform(), new Varying()]
const builder = new Builder(true, 'vertex')
console.log(nodes.map((node) => node.isGlobal(builder)).join(' '))
console.log(nodes.map((node) => node.describe(builder, 2)).join(' '))
export {}
//! expect: false true false
//! expect: node node vertex:2
