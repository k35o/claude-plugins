import { gitCallsIn } from './git'
import { argsOf, type Command, commandsIn, nameOf, operandsOf } from './shell'

type Ref = { repo: string; text: string }

const WRITING_SUBCOMMANDS = new Map([
  ['pr', /^(?:create|edit|comment|review|close|reopen|merge)$/u],
  ['issue', /^(?:create|edit|comment|close|reopen)$/u],
  ['release', /^(?:create|edit)$/u],
])

const writesWithApi = (args: string[], endpoint: string) =>
  endpoint === 'graphql'
    ? args.some(arg => /\bmutation\b/u.test(arg))
    : args.some(arg => /^(?:-[fF]|--field|--raw-field|--input)/u.test(arg))

const writesToGitHub = (command: Command) => {
  const args = argsOf(command)
  const [group = '', subcommand = ''] = operandsOf(args, /^(?:-R|--repo)$/u)

  return (
    nameOf(command) === 'gh' &&
    (group === 'api'
      ? writesWithApi(args, subcommand)
      : (WRITING_SUBCOMMANDS.get(group)?.test(subcommand) ?? false))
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
