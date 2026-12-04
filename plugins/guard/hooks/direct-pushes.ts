import { AT_GIT } from './shell'

export type Push = { at: number; dirs: string[]; branches: string[] }

export const CURRENT_BRANCH = 'HEAD'

const PUSH = new RegExp(String.raw`${AT_GIT}push(?=$|\s)([^\n;&|)]*)`, 'gu')

const branchOf = (refspec: string) => {
  const destination = refspec.replace(/^\+/u, '').split(':').at(-1) ?? ''

  return destination === '@' ? CURRENT_BRANCH : destination.replace(/^refs\/heads\//u, '')
}

export const pushesIn = (command: string): Push[] =>
  [...command.matchAll(PUSH)].map(({ index, 1: options = '', 2: args = '' }) => {
    const words = args.trim().split(/\s+/u).filter(Boolean)
    const [, ...refspecs] = words.filter(word => !word.startsWith('-'))
    const isTagsOnly = words.includes('--tags') && refspecs.length === 0

    return {
      at: index,
      dirs: [...options.matchAll(/-C\s+(\S+)/gu)].map(([, dir = '']) => dir),
      branches: refspecs.length > 0 ? refspecs.map(branchOf) : isTagsOnly ? [] : [CURRENT_BRANCH],
    }
  })

export const directPushReason = (branches: string[]) =>
  `${branches.join('、')} への直接の push です。main や既定ブランチには push せず、feature/・fix/・chore/ で始まるブランチに push して、そこから PR を出してください。`
