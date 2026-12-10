// A value import evaluates the module, and defining the class there applies
// its decorator even though nothing constructs the class.
//! expect-refusal: a decorator is not lowered
import { Unused } from './_decorated-class-module'

console.log('kind', typeof Unused)
