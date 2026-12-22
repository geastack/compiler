//! expect: sub|0|""|false
//! expect: data|0|""|false|1
//! emitted-lacks: gea_this->extraNumber =
//! emitted-lacks: gea_this->extraText =
//! emitted-lacks: gea_this->extraFlag =

// A field initializer that writes its carrier's value-initialized default is
// elided (`class-field-default-value-initializer.ts`), on the reasoning that
// the slot still holds that default when the initializer runs. A derived
// class's initializers run after its base's construction, so for `Sub` that
// reasoning is false: `Base` already stored 5, 'base' and true, and `Sub`'s
// own `n = 0` must overwrite them. Eliding it printed `5 "base" true`.
//
// `More` pins the other side: a base that runs no code and declares none of
// `More`'s keys stores nothing there, so `More`'s default stores stay elided.

class Base {
  n = 5
  s = 'base'
  on = true
}

class Sub extends Base {
  n = 0
  s = ''
  on = false
}

const x = new Sub()
console.log('sub|' + String(x.n) + '|' + JSON.stringify(x.s) + '|' + String(x.on))

class Data {
  count = 1
}

class More extends Data {
  extraNumber = 0
  extraText = ''
  extraFlag = false
}

const m = new More()
console.log('data|' + String(m.extraNumber) + '|' + JSON.stringify(m.extraText) + '|' + String(m.extraFlag) + '|' + String(m.count))
