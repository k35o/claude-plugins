// 名前だけで探すと rg python や git log --grep push まで拾うので、実行される位置（行頭や ; & | ( ` の直後）にあるコマンドだけを見る。
export const AT_COMMAND = String.raw`(?:^|[\n;&|(\x60])\s*(?:(?:do|then|else|env|exec|command|time|nohup)\s+)*(?:\w+=\S*\s+)*(?:\S*\/)?`

const CD = new RegExp(String.raw`${AT_COMMAND}cd\s+(?!-)("[^"]*"|'[^']*'|[^\s;&|)]+)`, 'gu')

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

export type Start = { cwd: string; home: string }

const resolved = (base: string, path: string, { home }: Start) => {
  const expanded = path
    .replace(/^(["'])(.*)\1$/su, '$2')
    .replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/u, home)

  return normalized(expanded.startsWith('/') ? expanded : `${base}/${expanded}`)
}

export const workdirAt = (command: string, at: number, start: Start) =>
  [...command.slice(0, at).matchAll(CD)].reduce(
    (dir, [, path = '']) => resolved(dir, path, start),
    start.cwd,
  )
