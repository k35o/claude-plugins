// 名前だけで探すと rg python や git log --grep push まで拾うので、実行される位置（行頭や ; & | ( ` の直後）にあるコマンドだけを見る。
export const AT_COMMAND = String.raw`(?:^|[\n;&|(\x60])\s*(?:(?:do|then|else|env|exec|command|time|nohup)\s+)*(?:\w+=\S*\s+)*(?:\S*\/)?`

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
