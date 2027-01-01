import { gitCallsIn } from './git'
import { argsOf, type Command, commandsIn, nameOf, operandsOf } from './shell'

type Ref = { repo: string; text: string }

const writesToGitHub = (command: Command) => {
  const [group = '', subcommand = ''] = operandsOf(argsOf(command), /^(?:-R|--repo)$/u)

  return (
    nameOf(command) === 'gh' &&
    /^(?:pr|issue)$/u.test(group) &&
    /^(?:create|edit|comment)$/u.test(subcommand)
  )
}

// バッククォートで囲んだ参照は GitHub がリンクにしないので、どちらのパターンも拾わない。
const SHORT_REF = /(?<![\w.`/-])([\w.-]+\/[\w.-]+)#\d+(?![\w`])/gu
const URL_REF =
  /(?<!`)https?:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/\d+(?![\w`])/gu

export const repoOf = (remote: string) =>
  /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/u.exec(remote)?.[1]?.toLowerCase()

export const refsIn = (source: string): Ref[] => {
  const commands = commandsIn(source)
  const isWriting =
    commands.some(writesToGitHub) ||
    gitCallsIn(commands).some(({ subcommand }) => subcommand === 'commit')

  return isWriting
    ? [SHORT_REF, URL_REF].flatMap(pattern =>
        [...source.matchAll(pattern)].map(([text, repo = '']) => ({
          repo: repo.toLowerCase(),
          text,
        })),
      )
    : []
}
