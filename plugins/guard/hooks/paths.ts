import type { Command } from './shell'

export type Start = { cwd: string; home: string }

export const normalized = (path: string) =>
  (path.startsWith('/') ? '/' : '') +
  path
    .split('/')
    .reduce<string[]>(
      (kept, part) =>
        part === '..' ? kept.slice(0, -1) : part === '' || part === '.' ? kept : [...kept, part],
      [],
    )
    .join('/')

export const resolved = (base: string, path: string, { home }: Start) => {
  const expanded = path.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/u, () => home)

  return normalized(expanded.startsWith('/') ? expanded : `${base}/${expanded}`)
}

export const workdirOf = ({ visitedDirs }: Command, start: Start, dirs: string[] = []) =>
  [...visitedDirs, ...dirs].reduce((dir, path) => resolved(dir, path, start), start.cwd)
