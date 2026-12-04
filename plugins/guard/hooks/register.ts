import type { Register } from 'claude-code'

import { unconventionalReason, unconventionalSubjectsIn } from './commit-messages'
import { CURRENT_BRANCH, directPushReason, pushesIn } from './direct-pushes'
import { refsIn, repoOf } from './external-refs'
import { packageManagerCallsIn, projectAt, wrongManagerReason } from './package-managers'
import { protectedFileReason, protectedRedirectReason } from './protected-paths'
import { workdirAt } from './shell'
import { runtimesIn } from './unmanaged-runtimes'
import { unsafeReason } from './unsafe-commands'

const commandOf = (input: unknown) =>
  typeof input === 'object' &&
  input !== null &&
  'command' in input &&
  typeof input.command === 'string'
    ? input.command
    : ''

const pathOf = (input: unknown) =>
  typeof input === 'object' &&
  input !== null &&
  'file_path' in input &&
  typeof input.file_path === 'string'
    ? input.file_path
    : ''

// 失敗したフックは飛ばされて下の判定がそのまま通るので、調べきれなかった操作は人に確認する。
const askPerson = () =>
  ({
    decision: 'ask',
    reason:
      'guard がこの操作を調べている途中で止まりました。安全かどうかを判定できていないので、内容を確かめてください。',
  }) as const

export const register: Register = on => {
  on('tool.check', { tool: 'Bash' }, (_$, e, next) => {
    const reason = unsafeReason(commandOf(e.input))

    return reason ? { decision: 'deny', reason } : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const refs = refsIn(commandOf(e.input))

    if (refs.length === 0) {
      return next(e)
    }

    const remote = (await $.session.repo())?.remote
    const here = remote ? repoOf(remote) : undefined
    const external = refs.filter(ref => ref.repo !== here).map(ref => ref.text)

    return external.length > 0
      ? {
          decision: 'deny',
          reason: `外部リポジトリの Issue・PR への参照（${external.join('、')}）が含まれています。GitHub が相手のリポジトリに被リンクを残すので、削るか、バッククォートで囲んでオートリンクを止めてください。`,
        }
      : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    // シムはインストール済みの全ての道具にあるので、コマンドの場所ではなく mise which の成否で、ここで有効かを見る。
    const checked = await Promise.all(
      runtimesIn(commandOf(e.input)).map(async bin => ({
        bin,
        isManaged: (await $.process.run(['mise', 'which', bin])).exitCode === 0,
      })),
    )
    const unmanaged = checked.filter(({ isManaged }) => !isManaged).map(({ bin }) => bin)

    return unmanaged.length > 0
      ? {
          decision: 'deny',
          reason: `mise で管理していない言語のコマンド（${unmanaged.join('、')}）を実行しようとしています。スクリプトは mise で管理している node、bun、deno で書いてください。この言語が要るなら、mise に足すかをユーザーに確認してください。`,
        }
      : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const command = commandOf(e.input)
    const calls = packageManagerCallsIn(command)

    if (calls.length === 0) {
      return next(e)
    }

    const start = { cwd: await $.session.cwd(), home: (await $.env.get('HOME')) ?? '' }
    const files = {
      list: (dir: string) => $.fs.list(dir),
      read: (path: string) => $.fs.read(path),
    }
    const checked = await Promise.all(
      calls.map(async call => ({
        call,
        project: await projectAt(files, workdirAt(command, call.at, start)),
      })),
    )
    const wrong = checked.flatMap(({ call, project }) =>
      project && project.manager !== call.manager ? [{ call, project }] : [],
    )

    return wrong.length > 0 ? { decision: 'deny', reason: wrongManagerReason(wrong) } : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, async ($, e, next) => {
    const command = commandOf(e.input)
    const pushes = pushesIn(command)

    if (pushes.length === 0) {
      return next(e)
    }

    const start = { cwd: await $.session.cwd(), home: (await $.env.get('HOME')) ?? '' }
    const pushed = await Promise.all(
      pushes.map(async ({ at, dirs, branches }) => {
        const cwd = workdirAt(command, at, start, dirs)
        const [current, remoteHead] = await Promise.all([
          $.process.run(['git', 'branch', '--show-current'], { cwd }),
          $.process.run(['git', 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], {
            cwd,
          }),
        ])
        const defaultBranch =
          remoteHead.exitCode === 0 ? remoteHead.stdout.trim().replace(/^[^/]+\//u, '') : 'main'

        return branches
          .map(branch => (branch === CURRENT_BRANCH ? current.stdout.trim() : branch))
          .filter(branch => branch === 'main' || branch === defaultBranch)
      }),
    )
    const direct = [...new Set(pushed.flat())]

    return direct.length > 0 ? { decision: 'deny', reason: directPushReason(direct) } : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, (_$, e, next) => {
    const subjects = unconventionalSubjectsIn(commandOf(e.input))

    return subjects.length > 0
      ? { decision: 'deny', reason: unconventionalReason(subjects) }
      : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: 'Bash' }, (_$, e, next) => {
    const reason = protectedRedirectReason(commandOf(e.input))

    return reason ? { decision: 'ask', reason } : next(e)
  }).catch(askPerson)

  on('tool.check', { tool: ['Edit', 'Write'] }, (_$, e, next) => {
    const reason = protectedFileReason(pathOf(e.input))

    return reason ? { decision: 'ask', reason } : next(e)
  }).catch(askPerson)
}
