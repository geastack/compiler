// Evaluating the imported module defines the base, whose static block
// constructs it through `this`, while this program only reads the subclass.
//! expect: base field
//! expect: base ctor
//! expect: kind function
import { Un } from './_subclass-of-class-constructed-by-its-own-static-block'

console.log('kind', typeof Un)
