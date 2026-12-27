// Evaluating the imported module runs the class's static block, which
// constructs the class through `this` while this program only reads it with
// `typeof`.
//! expect: ctor ran
//! expect: kind function
import { Un } from './_class-constructed-by-its-own-static-block'

console.log('kind', typeof Un)
