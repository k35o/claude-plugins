import { type Command, nameOf } from './shell'

const RUNTIME = /^(?:(?:python|pip)[\d.]*|ruby|gem|perl)$/u

export const runtimesIn = (commands: Command[]) => [
  ...new Set(commands.map(nameOf).filter(name => RUNTIME.test(name))),
]
