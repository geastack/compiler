//! expect: [1,2,3,4,5,6,7]
//! expect: [1,2,"three",4,"five"]
//! expect: [1,2,3]
//! emitted-lacks: ArrayObject<gea::Value>
export {}

function numeric() {
  const values: any[] = [1, 2, 3]
  return values.concat(4, [5, 6], 7)
}

function mixed() {
  const values: any[] = [1, 2]
  return values.concat('three', [4], 'five')
}

function unchanged() {
  const values: any[] = [1, 2, 3]
  return values.concat([])
}

console.log(JSON.stringify(numeric()))
console.log(JSON.stringify(mixed()))
console.log(JSON.stringify(unchanged()))
