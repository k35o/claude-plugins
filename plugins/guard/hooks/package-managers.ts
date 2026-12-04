import { AT_COMMAND } from './shell'

const MANAGERS = ['npm', 'pnpm', 'yarn', 'bun'] as const

type Manager = (typeof MANAGERS)[number]
type Action = 'install' | 'add' | 'remove' | 'update' | 'run' | 'exec' | 'test'

export type Call = { at: number; text: string; manager: Manager; action: Action; args: string[] }
export type Project = { manager: Manager; evidence: string }

type Files = {
  list: (dir: string) => Promise<readonly { name: string }[]>
  read: (path: string) => Promise<string>
}

const MANAGER_OF = new Map<string, Manager>([
  ['npm', 'npm'],
  ['npx', 'npm'],
  ['pnpm', 'pnpm'],
  ['yarn', 'yarn'],
  ['bun', 'bun'],
  ['bunx', 'bun'],
])

const ACTION_OF = new Map<string, Action>([
  ['install', 'install'],
  ['i', 'install'],
  ['ci', 'install'],
  ['add', 'install'],
  ['a', 'install'],
  ['uninstall', 'remove'],
  ['un', 'remove'],
  ['remove', 'remove'],
  ['rm', 'remove'],
  ['r', 'remove'],
  ['update', 'update'],
  ['up', 'update'],
  ['upgrade', 'update'],
  ['run', 'run'],
  ['run-script', 'run'],
  ['exec', 'exec'],
  ['x', 'exec'],
  ['test', 'test'],
  ['t', 'test'],
])

// bun test は package.json の test スクリプトではなく bun 自身のテストランナーを動かすので、スクリプトは bun run test で呼ぶ。
const COMMAND_OF: Record<Manager, Record<Action, string>> = {
  npm: {
    install: 'npm install',
    add: 'npm install',
    remove: 'npm uninstall',
    update: 'npm update',
    run: 'npm run',
    exec: 'npx',
    test: 'npm test',
  },
  pnpm: {
    install: 'pnpm install',
    add: 'pnpm add',
    remove: 'pnpm remove',
    update: 'pnpm update',
    run: 'pnpm run',
    exec: 'pnpm exec',
    test: 'pnpm test',
  },
  yarn: {
    install: 'yarn install',
    add: 'yarn add',
    remove: 'yarn remove',
    update: 'yarn up',
    run: 'yarn run',
    exec: 'yarn exec',
    test: 'yarn test',
  },
  bun: {
    install: 'bun install',
    add: 'bun add',
    remove: 'bun remove',
    update: 'bun update',
    run: 'bun run',
    exec: 'bunx',
    test: 'bun run test',
  },
}

const LOCKFILES: [string, Manager][] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
]

const CALL = new RegExp(
  String.raw`${AT_COMMAND}(npx|bunx|npm|pnpm|yarn|bun)(?=$|\s)([^\n;&|)]*)`,
  'gu',
)

const SCRIPT_FILE = /\/|\.[cm]?[jt]sx?$/u

const actionOf = (bin: string, words: string[]) => {
  const at = words.findIndex(word => !word.startsWith('-'))

  if (bin === 'npx' || bin === 'bunx') {
    return at === -1 ? undefined : { action: 'exec' as const, args: words }
  }

  const name = words[at]

  if (name === undefined) {
    return bin === 'yarn' && words.length === 0
      ? { action: 'install' as const, args: [] }
      : undefined
  }

  const action = ACTION_OF.get(name)
  const args = words.slice(at + 1)

  if (action === 'install' && args.some(arg => !arg.startsWith('-'))) {
    return { action: 'add' as const, args }
  }

  return action === undefined || (action === 'run' && SCRIPT_FILE.test(args[0] ?? ''))
    ? undefined
    : { action, args }
}

export const packageManagerCallsIn = (command: string) =>
  [...command.matchAll(CALL)].flatMap(({ index, 1: bin = '', 2: rest = '' }) => {
    const manager = MANAGER_OF.get(bin)
    const words = rest.trim().split(/\s+/u).filter(Boolean)
    const found = actionOf(bin, words)

    return manager && found
      ? [{ at: index, text: [bin, ...words].join(' '), manager, ...found } satisfies Call]
      : []
  })

const declaredIn = (packageJson: string) => {
  try {
    const { packageManager } = JSON.parse(packageJson) as { packageManager?: unknown }

    return typeof packageManager === 'string'
      ? MANAGERS.find(manager => packageManager.startsWith(`${manager}@`))
      : undefined
  } catch {
    return undefined
  }
}

// lockfile はワークスペースのルートにしかないので親をたどる。リポジトリの外の lockfile は別のプロジェクトのものなので、.git のある場所で止める。
export const projectAt = async (files: Files, dir: string): Promise<Project | undefined> => {
  const names = new Set((await files.list(dir).catch(() => [])).map(({ name }) => name))
  const declared = names.has('package.json')
    ? declaredIn(await files.read(`${dir}/package.json`))
    : undefined

  if (declared) {
    return { manager: declared, evidence: 'package.json の packageManager' }
  }

  const locks = LOCKFILES.filter(([file]) => names.has(file))
  const [first] = locks

  if (first && locks.every(([, manager]) => manager === first[1])) {
    return { manager: first[1], evidence: first[0] }
  }

  const parent = dir.replace(/\/[^/]*$/u, '') || '/'

  return locks.length > 0 || names.has('.git') || parent === dir
    ? undefined
    : projectAt(files, parent)
}

export const wrongManagerReason = (wrong: { call: Call; project: Project }[]) => {
  const projects = [
    ...new Set(
      wrong.map(
        ({ project }) =>
          `このプロジェクトは ${project.manager} で管理しています（${project.evidence}）。`,
      ),
    ),
  ]
  const fixes = wrong.map(
    ({ call, project }) =>
      `${call.text} ではなく ${[COMMAND_OF[project.manager][call.action], ...call.args].join(' ')}`,
  )

  return `${projects.join('')}${fixes.join('、')} を使ってください。`
}
