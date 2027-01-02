function makeProblem(data: object) {
  const problem = Object.assign(new Error('message'), { code: 0 })
  const updated = Reflect.set(problem, 'code', Reflect.get(data, 'code'))
  console.log(updated, problem.code, problem.message)
}
makeProblem({ code: 17 })
//! expect: true 17 message
