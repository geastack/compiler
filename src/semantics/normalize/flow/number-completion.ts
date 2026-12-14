import ts from '#typescript'
import { unwrapErasedExpression } from '../producers/erasure.js'

export const isBitwiseOperator = (operator: ts.SyntaxKind): boolean =>
  operator === ts.SyntaxKind.AmpersandToken ||
  operator === ts.SyntaxKind.BarToken ||
  operator === ts.SyntaxKind.CaretToken ||
  operator === ts.SyntaxKind.LessThanLessThanToken ||
  operator === ts.SyntaxKind.GreaterThanGreaterThanToken ||
  operator === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken ||
  operator === ts.SyntaxKind.AmpersandEqualsToken ||
  operator === ts.SyntaxKind.BarEqualsToken ||
  operator === ts.SyntaxKind.CaretEqualsToken ||
  operator === ts.SyntaxKind.LessThanLessThanEqualsToken ||
  operator === ts.SyntaxKind.GreaterThanGreaterThanEqualsToken ||
  operator === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken

/** Whether all normal completions of an exact source value are ECMAScript Numbers. */
export const sourceNumberCompletion = (
  expression: ts.Expression,
  valuesOf: (expression: ts.Expression) => readonly ts.Node[] | null,
  numericOperators: ReadonlySet<ts.SyntaxKind>,
  numericAssignments: ReadonlySet<ts.SyntaxKind>,
  isNumericCallResult: (call: ts.CallExpression) => boolean,
  isNumericRead: (read: ts.Expression) => boolean = () => false
): boolean => {
  const root = unwrapErasedExpression(expression)
  // Each operation can have alternative proofs. A source load requires
  // every reaching value, while a non-concatenating operation which can
  // accept BigInt needs a Number on at least one side. Mixing the two
  // numeric domains throws, so its normal result is then always a Number.
  const proofAlternatives = (node: ts.Expression): readonly (readonly ts.Expression[])[] => {
    if (ts.isNumericLiteral(node)) return [[]]
    if (ts.isConditionalExpression(node)) return [[node.whenTrue, node.whenFalse]]
    if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.PlusToken) return [[]]
      return node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.TildeToken ? [[node.operand]] : []
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind
      if (
        operator === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken ||
        operator === ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken
      )
        return [[]]
      if (numericOperators.has(operator) || numericAssignments.has(operator)) {
        if (ts.isNumericLiteral(unwrapErasedExpression(node.left)) || ts.isNumericLiteral(unwrapErasedExpression(node.right))) return [[]]
        return [[node.left], [node.right]]
      }
      if (operator === ts.SyntaxKind.PlusToken || operator === ts.SyntaxKind.PlusEqualsToken) return [[node.left, node.right]]
      if (operator === ts.SyntaxKind.EqualsToken || operator === ts.SyntaxKind.CommaToken) return [[node.right]]
      return []
    }
    if (isNumericRead(node)) return [[]]
    const values = valuesOf(node)
    if (ts.isCallExpression(node) && values?.length === 1 && values[0] === node && isNumericCallResult(node)) return [[]]
    return values?.length && !values.includes(node) && values.every(ts.isExpression) ? [values] : []
  }

  const pending = new Set([root])
  const alternatives = new Map<ts.Expression, readonly (readonly ts.Expression[])[]>()
  for (const node of pending) {
    const rules = proofAlternatives(node).map((inputs) => inputs.map(unwrapErasedExpression))
    alternatives.set(node, rules)
    for (const inputs of rules) for (const input of inputs) pending.add(input)
  }

  // First discard rules with an open or non-Number input. Then require an
  // actual Number seed for every surviving dependency, so recursive updates
  // can preserve the incoming domain but can never manufacture it unaided.
  const viable = new Set(pending)
  const supported = (inputs: readonly ts.Expression[]): boolean => inputs.every((input) => viable.has(input))
  for (;;) {
    const previous = viable.size
    for (const node of viable) if (!alternatives.get(node)!.some(supported)) viable.delete(node)
    if (!viable.has(root)) return false

    const grounded = new Set<ts.Expression>()
    for (;;) {
      const previousGrounded = grounded.size
      for (const node of viable) {
        if (
          alternatives
            .get(node)!
            .some((inputs) => supported(inputs) && (inputs.length === 0 || inputs.some((input) => grounded.has(input))))
        )
          grounded.add(node)
      }
      if (grounded.size === previousGrounded) break
    }
    for (const node of viable) if (!grounded.has(node)) viable.delete(node)
    if (!viable.has(root)) return false
    if (viable.size === previous) return true
  }
}
