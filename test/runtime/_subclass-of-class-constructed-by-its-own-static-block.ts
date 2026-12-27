const log = (s: string): number => {
  console.log(s)
  return 1
}

export class Base {
  k = log('base field')
  constructor() {
    console.log('base ctor')
  }
  static {
    Reflect.construct(this, [])
  }
}

export class Un extends Base {}
