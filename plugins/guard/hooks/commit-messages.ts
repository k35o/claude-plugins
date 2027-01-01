import { gitCallsIn } from './git'
import { type Command, nameOf, type Word } from './shell'

const MESSAGE = /^(?:-[aeinopqsvz]*m|--message=?)([\s\S]*)$/u
const MESSAGE_ON_STDIN = /^(?:-[aeinopqsvz]*F|--file=?)(-?)$/u

const CONVENTIONAL =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^()\s][^()]*\))?!?: \S/u

const firstLineOf = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .find(line => line !== '')

const subjectOf = ({ stdinTexts }: Command, args: Word[]) => {
  for (const [index, { text, substituted }] of args.entries()) {
    const next = args[index + 1]
    const message = MESSAGE.exec(text)?.[1]

    if (message !== undefined) {
      const value = message === '' ? next : { text: message, substituted }
      const heredoc = value?.text.startsWith('$(')
        ? value.substituted.find(command => nameOf(command) === 'cat')?.stdinTexts[0]
        : undefined

      return firstLineOf(heredoc ?? value?.text ?? '')
    }

    const stdin = MESSAGE_ON_STDIN.exec(text)?.[1]

    if (stdin === '-' || (stdin === '' && next?.text === '-')) {
      return firstLineOf(stdinTexts[0] ?? '')
    }
  }

  return undefined
}

// メッセージが変数やコマンド置換なら中身は実行するまでわからないので、$ で始まる 1 行目は見ない。
export const unconventionalSubjectsIn = (commands: Command[]) => [
  ...new Set(
    gitCallsIn(commands)
      .filter(({ subcommand }) => subcommand === 'commit')
      .map(({ command, args }) => subjectOf(command, args))
      .filter(
        (subject): subject is string =>
          subject !== undefined && !subject.startsWith('$') && !CONVENTIONAL.test(subject),
      ),
  ),
]

export const unconventionalReason = (subjects: string[]) =>
  `コミットメッセージの 1 行目（${subjects.map(subject => `「${subject}」`).join('、')}）が Conventional Commits の形になっていません。「<type>(<scope>): <要約>」の形で書いてください。type は feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert のどれかで、(<scope>) は省けます。破壊的な変更は type か scope の直後に ! を付けます。例: feat(auth): add passkey sign-in、fix: handle an empty config file、feat!: drop Node 18`
