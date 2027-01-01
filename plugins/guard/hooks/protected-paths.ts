import { normalized, resolved, type Start, workdirOf } from './paths'
import { argsOf, type Command, nameOf, operandsOf } from './shell'

const WRITE_SHELL_CONFIG =
  'シェル起動ファイル（~/.zshrc、~/.zshenv、~/.config/zsh/ など）や ~/.ssh への書き込みです。自動実行や認証情報の改ざんの経路になり得ます。'
const WRITE_AGENT_CONFIG =
  'Claude Code の設定やフック、プラグイン（.claude/settings*.json、hooks、plugins）への書き込みです。権限やガードを外す経路になり得ます。'

const SHELL_CONFIG =
  /^(?:\/root|\/home\/[^/]+|\/Users\/[^/]+)\/\.(?:ssh\/|zshrc|zshenv|zprofile|zlogin|bashrc|bash_profile|bash_login|profile\b|gitconfig|config\/zsh\/)/iu
const AGENT_CONFIG = /\.claude\/(?:settings[\w.-]*\.json|hooks\/|plugins\/)/iu

const WRITES = new Set(['>', '>>', '>|', '>&', '&>', '&>>', '<>'])

export type FileWrite = { command: Command; path: string }

export const fileWritesIn = (commands: Command[]): FileWrite[] =>
  commands.flatMap(command =>
    [
      ...command.redirects
        .filter(({ operator }) => WRITES.has(operator))
        .map(({ target }) => target.text),
      ...(nameOf(command) === 'tee' ? operandsOf(argsOf(command)) : []),
    ].map(path => ({ command, path })),
  )

export const protectedFileReason = (path: string) => {
  const file = normalized(path)

  return SHELL_CONFIG.test(file)
    ? WRITE_SHELL_CONFIG
    : AGENT_CONFIG.test(file)
      ? WRITE_AGENT_CONFIG
      : undefined
}

export const protectedWriteReason = (writes: FileWrite[], start: Start) =>
  writes
    .map(({ command, path }) =>
      protectedFileReason(resolved(workdirOf(command, start), path, start)),
    )
    .find(reason => reason !== undefined)
