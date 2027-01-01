import { type GitCall, gitCallsIn } from './git'
import { type Command, operandsOf } from './shell'

export type Push = { command: Command; dirs: string[]; branches: string[] }

export const CURRENT_BRANCH = 'HEAD'

const TAKES_VALUE = /^(?:-o|--push-option|--repo|--receive-pack|--exec)$/u
const PUSHES_EVERY_BRANCH = new Set(['--all', '--branches', '--mirror'])
const CREATES_BRANCH = /^(?:-[cCbB]|--create|--force-create|--orphan)$/u
const ASKS_CURRENT_BRANCH =
  /^\$\(\s*git\s+(?:branch\s+--show-current|rev-parse\s+--abbrev-ref\s+HEAD|symbolic-ref\s+--short\s+HEAD)\s*\)$/u

const branchOf = (refspec: string) => {
  const destination = refspec.replace(/^\+/u, '').split(':').at(-1) ?? ''

  return destination === '@' || ASKS_CURRENT_BRANCH.test(destination)
    ? CURRENT_BRANCH
    : destination.replace(/^(?:refs\/)?heads\//u, '')
}

const textsOf = ({ args }: GitCall) => args.map(({ text }) => text)

const placeOf = ({ command, dirs }: GitCall) => JSON.stringify([...command.visitedDirs, ...dirs])

// git checkout <名前> はファイルを戻すだけのこともあるので、今いるブランチも候補に残す。
const branchesAfter = (call: GitCall) => {
  const args = textsOf(call)
  const created = args.findIndex(arg => CREATES_BRANCH.test(arg))
  const [target = '-'] = created === -1 ? operandsOf(args) : args.slice(created + 1)

  if (target === '-') {
    return [CURRENT_BRANCH]
  }

  return call.subcommand === 'switch' || created !== -1 ? [target] : [CURRENT_BRANCH, target]
}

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

export const pushesIn = (commands: Command[]): Push[] => {
  const calls = gitCallsIn(commands)

  return calls.flatMap((call, index) => {
    const moved = calls
      .slice(0, index)
      .findLast(
        other =>
          /^(?:switch|checkout)$/u.test(other.subcommand) && placeOf(other) === placeOf(call),
      )
    const current = moved ? branchesAfter(moved) : [CURRENT_BRANCH]

    return call.subcommand === 'push'
      ? [
          {
            command: call.command,
            dirs: call.dirs,
            branches: pushedBy(call).flatMap(branch =>
              branch === CURRENT_BRANCH ? current : [branch],
            ),
          },
        ]
      : []
  })
}

export const directPushReason = (branches: string[]) =>
  `${branches.join('、')} への直接の push です。main や既定ブランチには push せず、feature/・fix/・chore/ で始まるブランチに push して、そこから PR を出してください。`
