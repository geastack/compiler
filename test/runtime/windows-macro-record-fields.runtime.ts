//! expect: 4 2 3 5 6 7
export {}
class Settings {
  small = 1
  hyper = 2
  gea_macro_small = 3
}
const s = new Settings()
const record = { cdecl: 5, pascal: 6, interface: 7 }
s.small += s.gea_macro_small
console.log(s.small, s.hyper, s.gea_macro_small, record.cdecl, record.pascal, record.interface)
