import { AT_COMMAND } from './shell'

const RUNTIME = new RegExp(
  String.raw`${AT_COMMAND}((?:python|pip)[\d.]*|ruby|gem|perl)(?=$|\s)`,
  'gu',
)

export const runtimesIn = (command: string) => [
  ...new Set([...command.matchAll(RUNTIME)].map(([, bin = '']) => bin)),
]
