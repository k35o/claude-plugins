export type Word = { text: string; isQuoted: boolean; substituted: Command[] }
export type Redirect = { operator: string; target: Word }
export type Command = {
  words: Word[]
  redirects: Redirect[]
  stdinTexts: string[]
  upstream: Command[]
  visitedDirs: string[]
}

type Wrapper = { takesValue: RegExp; operands: number }

const NEVER = /(?!)/u

const wrapper = (takesValue = NEVER, operands = 0): Wrapper => ({
  takesValue,
  operands,
})

const WRAPPERS = new Map([
  ['builtin', wrapper()],
  ['caffeinate', wrapper(/^-[a-z]*[tw]$/u)],
  ['command', wrapper()],
  ['env', wrapper(/^(?:-[a-z]*[uC]|--unset|--chdir)$/u)],
  ['exec', wrapper(/^-[a-z]*a$/u)],
  ['nice', wrapper(/^(?:-n|--adjustment)$/u)],
  ['nohup', wrapper()],
  ['setsid', wrapper()],
  ['stdbuf', wrapper(/^-[ioe]$/u)],
  ['sudo', wrapper(/^(?:-[a-zA-Z]*[ughpCDRTU]|--user|--group)$/u)],
  ['time', wrapper()],
  ['timeout', wrapper(/^(?:-[sk]|--signal|--kill-after)$/u, 1)],
  ['xargs', wrapper(/^-[a-zA-Z0]*[nPIJLRSsdEa]$/u)],
])

const KEYWORDS = new Set([
  'if',
  'then',
  'elif',
  'else',
  'fi',
  'while',
  'until',
  'do',
  'done',
  'esac',
  '!',
  '{',
  '}',
])
const ASSIGNMENT = /^\w+(?:\[[^\]]*\])?\+?=/u

const SHELL = /^(?:sh|bash|zsh|dash|ksh)$/u
const SHELL_TAKES_VALUE = /^(?:-[a-zA-Z]*[oO]|--rcfile|--init-file)$/u
const INTERPRETER = /^(?:python[\d.]*|node|perl|ruby|bun|deno)$/u
const INLINE_PROGRAM = /^(?:-\w*[cemp]|--eval|--print)/u
const STDIN = new Set([undefined, '-', '/dev/stdin'])

const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export const nameOf = ({ words }: Command) => basename(words[0]?.text ?? '')

export const argsOf = ({ words }: Command) => words.slice(1).map(({ text }) => text)

export const operandIndexes = (args: string[], takesValue = NEVER) =>
  args.flatMap((arg, index) =>
    (arg.startsWith('-') && arg !== '-') || takesValue.test(args[index - 1] ?? '') ? [] : [index],
  )

export const operandsOf = (args: string[], takesValue = NEVER) =>
  operandIndexes(args, takesValue).map(index => args[index] ?? '')

const withoutPrefix = (words: Word[]): Word[] => {
  const start = words.findIndex(
    ({ text, isQuoted }) => !ASSIGNMENT.test(text) && (isQuoted || !KEYWORDS.has(text)),
  )
  const rest = start === -1 ? [] : words.slice(start)
  const args = rest.slice(1)
  const name = basename(rest[0]?.text ?? '')
  const found = WRAPPERS.get(name)

  if (!found || (name === 'command' && /^-[vV]/u.test(args[0]?.text ?? ''))) {
    return rest
  }

  const indexes = operandIndexes(
    args.map(({ text }) => text),
    found.takesValue,
  )
  const first = indexes[found.operands]
  const wrapped = first === undefined ? [] : withoutPrefix(args.slice(first))

  return wrapped.length > 0 ? wrapped : rest
}

const shellScriptOf = ({ words }: Command) => {
  const args = words.slice(1)
  const [at = args.length] = operandIndexes(
    args.map(({ text }) => text),
    SHELL_TAKES_VALUE,
  )
  const options = args.slice(0, at).map(({ text }) => text)

  return {
    word: args[at],
    isInline: options.some(option => /^-[a-zA-Z]*c/u.test(option)),
    readsStdin: options.some(option => /^-[a-zA-Z]*s/u.test(option)),
  }
}

export const runsStdin = (command: Command) => {
  const name = nameOf(command)

  if (SHELL.test(name)) {
    const { word, isInline, readsStdin } = shellScriptOf(command)

    return !isInline && (readsStdin || STDIN.has(word?.text))
  }

  const args = argsOf(command)
  const [script] = operandsOf(
    /^(?:bun|deno)$/u.test(name) ? args.filter(arg => arg !== 'run') : args,
  )

  return INTERPRETER.test(name) && !args.some(arg => INLINE_PROGRAM.test(arg)) && STDIN.has(script)
}

export const shellCodeIn = (command: Command): Word[] => {
  const name = nameOf(command)
  const args = command.words.slice(1)

  if (name === 'eval') {
    return args
  }

  if (name === 'source' || name === '.') {
    return args.slice(0, 1)
  }

  if (!SHELL.test(name)) {
    return []
  }

  const { word } = shellScriptOf(command)

  return [
    ...(word ? [word] : []),
    ...(runsStdin(command) ? command.redirects.map(({ target }) => target) : []),
  ]
}

const nestedIn = (command: Command): Command[] => {
  const name = nameOf(command)
  const scriptsOf = () => {
    if (name === 'eval') {
      return [argsOf(command).join(' ')]
    }

    if (!SHELL.test(name)) {
      return []
    }

    const { word, isInline } = shellScriptOf(command)

    return isInline && word ? [word.text] : runsStdin(command) ? command.stdinTexts : []
  }

  if (name === 'find') {
    return command.words.flatMap(({ text }, index) => {
      const rest = command.words.slice(index + 1)
      const end = rest.findIndex(word => word.text === ';' || word.text === '+')

      return /^-(?:exec|ok)(?:dir)?$/u.test(text)
        ? commandsOf({
            ...command,
            words: rest.slice(0, end === -1 ? rest.length : end),
          })
        : []
    })
  }

  return scriptsOf().flatMap(script => commandsIn(script, command.visitedDirs))
}

const unwrapped = (command: Command) => ({
  ...command,
  words: withoutPrefix(command.words),
})

export const commandsOf = (command: Command): Command[] => {
  const own = unwrapped(command)

  return [own, ...nestedIn(own)]
}

const BLANK = /(?:[ \t\r]|\\\n)+/uy
const SEPARATOR = /&&|&(?!>)|\|\||\|&|;;|[\n;|]/uy
const REDIRECT = /&>>|&>|<<<|<<-|<<|<>|<&|>>|>\||>&|[<>](?!\()/uy
const FILE_DESCRIPTOR = /\d+(?=[<>])/uy
const COMMENT = /#[^\n]*/uy
const PLAIN = /[^ \t\r\n;&|()<>$`"'\\]+/uy
const PLAIN_IN_QUOTES = /[^"$`\\]+/uy
const ESCAPED = /\\[\s\S]?/uy
const ESCAPED_IN_QUOTES = /\\[$`"\\\n]/uy
const BACKQUOTED = /`((?:[^`\\]|\\[\s\S])*)`?/uy
const ANSI_ESCAPES = new Map([
  ['n', '\n'],
  ['t', '\t'],
])

const createParser = (source: string) => {
  let at = 0
  let heredocEnd: number | undefined

  const take = (pattern: RegExp) => {
    pattern.lastIndex = at
    const text = pattern.exec(source)?.[0] ?? ''
    at += text.length

    return text
  }

  const readArithmetic = (word: Word, dirs: string[]) => {
    let depth = 2

    while (at < source.length && depth > 0) {
      const paren = take(/[()]/uy)
      depth += paren === '(' ? 1 : paren === ')' ? -1 : 0

      if (paren === '' && take(/[^()$`]+/uy) === '') {
        readExpansion({ ...word }, dirs)
      }
    }
  }

  const readExpansion = (word: Word, dirs: string[]) => {
    const from = at

    if (take(/\$\(\(/uy)) {
      readArithmetic(word, dirs)
    } else if (take(/[$<>]\(/uy)) {
      word.substituted.push(...readList(true, dirs))
    } else if (take(/\$\{/uy)) {
      while (at < source.length && !take(/\}/uy)) {
        if (take(/"/uy)) {
          readDoubleQuoted({ ...word }, dirs)
        } else if (!take(/[^}"$`\\]+/uy) && !take(ESCAPED)) {
          readExpansion({ ...word }, dirs)
        }
      }
    } else if (source[at] === '`') {
      const script = take(BACKQUOTED).replaceAll(/^`|`$/gu, '')
      word.substituted.push(...commandsIn(script.replaceAll(/\\([`\\$])/gu, '$1'), dirs))
    } else {
      take(/[\s\S]/uy)
    }

    word.text += source.slice(from, at)
  }

  const readDoubleQuoted = (word: Word, dirs: string[], end = /"/uy) => {
    while (at < source.length && !take(end)) {
      const plain = take(PLAIN_IN_QUOTES)
      const escaped = plain ? '' : take(ESCAPED_IN_QUOTES)
      word.text += plain || (escaped === '\\\n' ? '' : escaped.slice(1))

      if (!plain && !escaped) {
        readExpansion(word, dirs)
      }
    }
  }

  const readArray = (word: Word, dirs: string[]) => {
    while (at < source.length && !take(/\)/uy)) {
      if (!take(/[ \t\r\n;&|(<>]/uy)) {
        word.substituted.push(...readWord(dirs).substituted)
      }
    }
  }

  const readWord = (dirs: string[]): Word => {
    const word: Word = { text: '', isQuoted: false, substituted: [] }

    if (/^[<>]\(/u.test(source.slice(at, at + 2))) {
      readExpansion(word, dirs)
    }

    while (at < source.length && !/[ \t\r\n;&|)<>]/u.test(source[at] ?? '')) {
      if (source[at] === '(') {
        if (!/^\w+\+?=$/u.test(word.text)) {
          break
        }

        take(/\(/uy)
        readArray(word, dirs)
        continue
      }

      const plain = take(PLAIN)
      const quote = plain ? '' : take(/\$?["']/uy)
      word.text += plain
      word.isQuoted ||= quote !== ''

      if (quote.endsWith('"')) {
        readDoubleQuoted(word, dirs)
      } else if (quote === "$'") {
        word.text += take(/(?:[^'\\]|\\[\s\S])*/uy).replace(
          /\\([\s\S])/gu,
          (_, char: string) => ANSI_ESCAPES.get(char) ?? char,
        )
        take(/'/uy)
      } else if (quote === "'") {
        word.text += take(/[^']*/uy)
        take(/'/uy)
      } else if (!plain) {
        const escaped = take(ESCAPED)
        word.text += escaped === '\\\n' ? '' : escaped.slice(1)

        if (!escaped) {
          readExpansion(word, dirs)
        }
      }
    }

    return word
  }

  const readHeredoc = (operator: string, delimiter: string) => {
    const lineEnd = source.indexOf('\n', at)
    const from = heredocEnd ?? (lineEnd === -1 ? source.length : lineEnd + 1)
    const lines = source.slice(from).split('\n')
    const closing = lines.findIndex(
      line => (operator === '<<-' ? line.replace(/^\t+/u, '') : line) === delimiter,
    )
    const body = lines.slice(0, closing === -1 ? lines.length : closing).join('\n')
    heredocEnd =
      closing === -1
        ? source.length
        : Math.min(from + lines.slice(0, closing + 1).join('\n').length + 1, source.length)

    return body
  }

  const readRedirect = (operator: string, stdinTexts: string[], dirs: string[]): Redirect => {
    take(BLANK)
    const target = readWord(dirs)

    if (operator === '<<<') {
      stdinTexts.push(target.text)
    } else if (operator.startsWith('<<')) {
      const body = readHeredoc(operator, target.text)
      stdinTexts.push(body)
      target.substituted.push(...(target.isQuoted ? [] : createParser(body).substitutions(dirs)))
    }

    return { operator, target }
  }

  const readList = (isNested: boolean, from: string[], inherited: Command[] = []): Command[] => {
    const found: Command[] = []
    let dirs = from
    let upstream = inherited
    let group: Command[] = []
    let words: Word[] = []
    let redirects: Redirect[] = []
    let stdinTexts: string[] = []
    let openCases = 0

    const finish = (separator = '') => {
      const command = {
        words,
        redirects,
        stdinTexts,
        upstream,
        visitedDirs: dirs,
      }
      const substituted = [...words, ...redirects.map(({ target }) => target)].flatMap(
        word => word.substituted,
      )
      const commands =
        words.length + redirects.length > 0 ? [...substituted, ...commandsOf(command)] : []
      const own = unwrapped(command)
      const [target = '~'] = operandsOf(argsOf(own))

      found.push(...commands)
      upstream =
        separator.startsWith('|') && separator !== '||'
          ? [...upstream, ...group, ...commands]
          : inherited
      dirs = nameOf(own) === 'cd' && target !== '-' ? [...dirs, target] : dirs
      openCases += nameOf(own) === 'case' ? 1 : words[0]?.text === 'esac' ? -1 : 0
      group = []
      words = []
      redirects = []
      stdinTexts = []
    }

    while (at < source.length) {
      take(BLANK)
      const separator = take(SEPARATOR)

      if (separator) {
        finish(separator)

        if (separator === '\n' && heredocEnd !== undefined) {
          at = heredocEnd
          heredocEnd = undefined
        }
      } else if (take(/\)/uy)) {
        const isCaseHeader = withoutPrefix(words)[0]?.text === 'case'
        const isCasePattern = openCases > 0 && words[0]?.text !== 'esac'

        if (isCaseHeader) {
          finish()
        } else if (isCasePattern || !isNested) {
          words = []
        } else {
          break
        }
      } else if (take(/\(\(/uy)) {
        readArithmetic({ text: '', isQuoted: false, substituted: found }, dirs)
      } else if (take(/\(/uy)) {
        if (words.length > 0) {
          finish()
        }

        group = readList(true, dirs, upstream)
        found.push(...group)
      } else if (!take(COMMENT) && at < source.length) {
        take(FILE_DESCRIPTOR)
        const operator = take(REDIRECT)

        if (operator) {
          redirects.push(readRedirect(operator, stdinTexts, dirs))
        } else {
          words.push(readWord(dirs))
        }
      }
    }

    finish()

    return found
  }

  return {
    commands: (dirs: string[]) => readList(false, dirs),
    substitutions: (dirs: string[]) => {
      const word: Word = { text: '', isQuoted: true, substituted: [] }

      while (at < source.length) {
        readDoubleQuoted(word, dirs)
      }

      return word.substituted
    },
  }
}

export const commandsIn = (source: string, dirs: string[] = []): Command[] =>
  createParser(source).commands(dirs)
