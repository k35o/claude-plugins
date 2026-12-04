import { AT_GIT } from './shell'

const COMMIT = new RegExp(String.raw`${AT_GIT}commit(?=$|\s)`, 'gu')

const SOURCE =
  /\s(?:(?:-[a-zA-Z]*m|--message)(?:=|\s*)("\$\(cat\s+<<|"(?:[^"\\]|\\.)*"|'[^']*'|[^\s;&|)]+)|(?:-[a-zA-Z]*F|--file)(?:=|\s*)-(?=\s|$))/u
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2(?!\w)/u

const CONVENTIONAL =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^()\s][^()]*\))?!?: \S/u

const firstLineOf = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .find(line => line !== '')

const subjectOf = (args: string) => {
  const source = SOURCE.exec(args)

  if (!source) {
    return undefined
  }

  const [, message] = source

  if (message === undefined || message.startsWith('"$(cat')) {
    return firstLineOf(HEREDOC.exec(args.slice(source.index))?.[3] ?? '')
  }

  return firstLineOf(message.replace(/^(["'])([\s\S]*)\1$/u, '$2'))
}

// メッセージが変数やコマンド置換なら中身は実行するまでわからないので、$ で始まる 1 行目は見ない。
export const unconventionalSubjectsIn = (command: string) => [
  ...new Set(
    [...command.matchAll(COMMIT)]
      .map(({ index, 0: matched }) => subjectOf(command.slice(index + matched.length)))
      .filter(
        (subject): subject is string =>
          subject !== undefined && !subject.startsWith('$') && !CONVENTIONAL.test(subject),
      ),
  ),
]

export const unconventionalReason = (subjects: string[]) =>
  `コミットメッセージの 1 行目（${subjects.map(subject => `「${subject}」`).join('、')}）が Conventional Commits の形になっていません。「<type>(<scope>): <要約>」の形で書いてください。type は feat、fix、docs、style、refactor、perf、test、build、ci、chore、revert のどれかで、(<scope>) は省けます。破壊的な変更は type か scope の直後に ! を付けます。例: feat(auth): add passkey sign-in、fix: handle an empty config file、feat!: drop Node 18`
