// @ts-nocheck
export {}

if ('object' === typeof Reflect && Reflect.construct) {
  console.log('present')
} else {
  console.log(Reflect.ownKeys(null).length)
}

{
  const Reflect = { construct: false }
  if ('object' === typeof Reflect && Reflect.construct) {
    console.log('wrong')
  } else {
    console.log('fallback')
  }
}

//! expect: present
//! expect: fallback
