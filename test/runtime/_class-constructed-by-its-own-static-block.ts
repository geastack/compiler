export class Un {
  constructor() {
    console.log('ctor ran')
  }
  static {
    Reflect.construct(this, [])
  }
}
