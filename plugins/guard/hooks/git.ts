import { argsOf, type Command, nameOf, operandIndexes, type Word } from './shell'

export type GitCall = {
  command: Command
  dirs: string[]
  subcommand: string
  args: Word[]
}

const TAKES_VALUE =
  /^(?:-[Cc]|--git-dir|--work-tree|--namespace|--super-prefix|--config-env|--attr-source)$/u

export const gitCallsIn = (commands: Command[]): GitCall[] =>
  commands
    .filter(command => nameOf(command) === 'git')
    .flatMap(command => {
      const args = argsOf(command)
      const [at] = operandIndexes(args, TAKES_VALUE)

      return at === undefined
        ? []
        : [
            {
              command,
              dirs: args.slice(0, at).filter((_, index) => args[index - 1] === '-C'),
              subcommand: args[at] ?? '',
              args: command.words.slice(at + 2),
            },
          ]
    })
