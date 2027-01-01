import { type GitCall, gitCallsIn } from './git'
import { type Command, operandsOf } from './shell'

export type Push = { command: Command; dirs: string[]; branches: string[] }

export const CURRENT_BRANCH = 'HEAD'

const TAKES_VALUE = /^(?:-o|--push-option|--repo|--receive-pack|--exec)$/u
const PUSHES_EVERY_BRANCH = new Set(['--all', '--branches', '--mirror'])
const ASKS_CURRENT_BRANCH =
  /^\$\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)\s*\)$/u

const branchOf = (refspec: string) => {
  const destination = refspec.replace(/^\+/u, '').split(':').at(-1) ?? ''

  return destination === '@' || ASKS_CURRENT_BRANCH.test(destination)
    ? CURRENT_BRANCH
    : destination.replace(/^(?:refs\/)?heads\//u, '')
}

const textsOf = ({ args }: GitCall) => args.map(({ text }) => text)

const pushedBy = (call: GitCall) => {
  const args = textsOf(call)
  const [, ...refspecs] = operandsOf(args, TAKES_VALUE)

  if (args.some(arg => PUSHES_EVERY_BRANCH.has(arg))) {
    return ['main']
  }

  return refspecs.length > 0
    ? refspecs.map(branchOf)
    : args.includes('--tags')
      ? []
      : [CURRENT_BRANCH]
}

export const pushesIn = (commands: Command[]): Push[] =>
  gitCallsIn(commands)
    .filter(({ subcommand }) => subcommand === 'push')
    .map(call => ({ command: call.command, dirs: call.dirs, branches: pushedBy(call) }))

export const directPushReason = (branches: string[]) =>
  `${branches.join('、')} への直接の push です。main や既定ブランチには push せず、feature/・fix/・chore/ で始まるブランチに push して、そこから PR を出してください。`
