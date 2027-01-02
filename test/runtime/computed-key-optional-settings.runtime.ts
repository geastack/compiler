//! expect: TAA undefined
//! expect: undefined 3
function set(k: 'aa' | 'scale', v: string | number) {
  return { [k]: v }
}
function config(settings: { aa?: string | number; scale?: string | number; mode?: string | number }) {
  console.log(settings.aa, settings.scale)
}
config(set('aa', 'TAA'))
config(set('scale', 3))
