import {
  argsOf,
  type Command,
  commandsOf,
  nameOf,
  operandIndexes,
  operandsOf,
  runsStdin,
  shellCodeIn,
} from './shell'

type Rule = { matches: (command: Command) => boolean; reason: string }

const WORLD_WRITABLE =
  /^(?:[0-7]{0,3}[2367]$|(?:[ugoa]*[-+=][rwxXst]*,)*[ugoa]*[oa][ugoa]*[+=][rwxXst]*w)/u

const FNOX_TAKES_VALUE =
  /^(?:-[cP]|--config|--profile|--if-missing|--only|--except|--refresh|--timeout)$/u

const isFetching = (command: Command) => /^(?:curl|wget|fetch)$/u.test(nameOf(command))

const readsKeychain = (command: Command) => {
  const args = argsOf(command)
  const [subcommand = ''] = operandsOf(args)

  if (nameOf(command) !== 'security') {
    return false
  }

  return /^find-(?:generic|internet)-password$/u.test(subcommand)
    ? args.some(arg => /^-[a-zA-Z]*[wg]$/u.test(arg))
    : subcommand === 'dump-keychain'
      ? args.some(arg => /^-[a-zA-Z]*d$/u.test(arg))
      : subcommand === 'export'
}

const printsFnoxValues = (command: Command) => {
  const args = argsOf(command)
  const [at = args.length, wrapped = args.length] = operandIndexes(args, FNOX_TAKES_VALUE)
  const subcommand = args[at] ?? ''

  if (nameOf(command) !== 'fnox') {
    return false
  }

  if (/^(?:exec|x)$/u.test(subcommand)) {
    return commandsOf({
      ...command,
      words: command.words.slice(wrapped + 1),
    }).some(inner => /^(?:printenv|env)$/u.test(nameOf(inner)))
  }

  return /^(?:list|ls|secrets)$/u.test(subcommand)
    ? args.some(arg => /^(?:--values|-[a-zA-Z]*V[a-zA-Z]*)$/u.test(arg))
    : /^(?:get|export|ex|env)$/u.test(subcommand)
}

const RULES: Rule[] = [
  {
    matches: command => runsStdin(command) && command.upstream.some(isFetching),
    reason:
      'リモートのスクリプトをパイプで直接シェルやインタプリタに渡しています（curl | bash 型）。一旦ファイルに保存し、内容を確認してから実行してください。',
  },
  {
    matches: command =>
      shellCodeIn(command).some(({ substituted }) => substituted.some(isFetching)),
    reason:
      'eval・sh -c "$(curl …)"・<(curl …) でリモート取得したコードを実行しようとしています。一旦ファイルに保存し、内容を確認してから実行してください。',
  },
  {
    matches: command =>
      nameOf(command) === 'chmod' && WORLD_WRITABLE.test(operandsOf(argsOf(command))[0] ?? ''),
    reason:
      'chmod で誰でも書き込める権限（777、666、o+w など）にしようとしています。必要最小の権限（例: 644 / 755）を指定してください。',
  },
  {
    matches: command => readsKeychain(command) || printsFnoxValues(command),
    reason:
      'キーチェーンや fnox から秘密の値を出力に読み出そうとしています。値は fnox exec -P <profile> -- <command> で必要なコマンドにだけ渡してください。',
  },
]

export const unsafeReason = (commands: Command[]) =>
  RULES.find(({ matches }) => commands.some(matches))?.reason
