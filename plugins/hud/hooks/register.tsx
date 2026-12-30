import type { EngineInterface, Register, SessionRateLimit } from 'claude-code'

type Weather = {
  wmoCode: number
  temperature: number
  isDay: boolean
  high: number
  low: number
  rainChance: number
}

type Reading = {
  limits: SessionRateLimit[]
  at: number
}

const MINUTE = 60_000
const WEATHER_INTERVAL = 30 * MINUTE
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const USAGE_KEY = 'usage'
const WINDOWS = ['five_hour', 'seven_day'] as const
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const LABELS: Record<string, string> = { five_hour: '5h', seven_day: '7d' }
const BAR_WIDTH = 48
const BAR_HEIGHT = 6
// プロンプト欄に `!ds` を入れても bash モードにはならず、ただの文字として送られるので、
// ここから走らせる。ds は zsh の alias なので、.zshrc を読んでから eval で展開する。
// 開いているプロジェクトの mise の設定で `mise install` しないよう、ホームに移る。
const DOTFILES_UPDATE = ['zsh', '-c', 'cd; source ~/.zshrc; eval ds']
const FAILURE_LINES = 20

const pad = (n: number) => String(n).padStart(2, '0')

const formatTime = (date: Date) => `${date.getHours()}:${pad(date.getMinutes())}`

const formatDay = (date: Date) => `${date.getMonth() + 1}/${date.getDate()}`

const formatNow = (now: Date) =>
  `${formatDay(now)}(${WEEKDAYS[now.getDay()]}) ${formatTime(now)}`

const formatReset = (resetsAt: string, now: Date) => {
  const reset = new Date(resetsAt)

  return reset.toDateString() === now.toDateString()
    ? formatTime(reset)
    : formatDay(reset)
}

const barColor = (percentUsed: number) =>
  percentUsed >= 90 ? '#dc2626' : percentUsed >= 70 ? '#d97706' : '#0d9488'

const barSvg = (percentUsed: number) => {
  const fill = (BAR_WIDTH * Math.min(100, Math.max(0, percentUsed))) / 100
  const radius = BAR_HEIGHT / 2

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BAR_WIDTH}" height="${BAR_HEIGHT}">` +
    `<rect width="${BAR_WIDTH}" height="${BAR_HEIGHT}" rx="${radius}" fill="#808080" fill-opacity="0.3"/>` +
    `<rect width="${fill}" height="${BAR_HEIGHT}" rx="${radius}" fill="${barColor(percentUsed)}"/>` +
    '</svg>'
  )
}

const weatherEmoji = ({ wmoCode: code, isDay }: Weather) => {
  if (code <= 1) return isDay ? '☀️' : '🌙'
  if (code === 2) return '⛅'
  if (code === 3) return '☁️'
  if (code <= 48) return '🌫️'
  if (code >= 95) return '⛈️'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄️'

  return '🌧️'
}

const parseWeather = (text: string): Weather | undefined => {
  const { current, daily } = JSON.parse(text)
  const weather = {
    wmoCode: current?.weather_code,
    temperature: current?.temperature_2m,
    isDay: current?.is_day === 1,
    high: daily?.temperature_2m_max?.[0],
    low: daily?.temperature_2m_min?.[0],
    rainChance: daily?.precipitation_probability_max?.[0],
  }
  const { isDay, ...numbers } = weather

  return Object.values(numbers).every(value => typeof value === 'number')
    ? weather
    : undefined
}

const parseUsage = (text: string): SessionRateLimit[] => {
  const usage = JSON.parse(text)

  return WINDOWS.flatMap(kind => {
    const window = usage?.[kind]

    if (typeof window?.utilization !== 'number') {
      return []
    }

    return [
      typeof window.resets_at === 'string'
        ? { kind, percentUsed: window.utilization, resetsAt: window.resets_at }
        : { kind, percentUsed: window.utilization },
    ]
  })
}

const isBehind = (text: string) => {
  const count = text.trim()

  return /^\d+$/.test(count) && Number(count) > 0
}

const isReading = (value: unknown): value is Reading =>
  typeof value === 'object' &&
  value !== null &&
  'at' in value &&
  typeof value.at === 'number' &&
  'limits' in value &&
  Array.isArray(value.limits)

const newer = (a: Reading | undefined, b: Reading | undefined) =>
  b !== undefined && (a === undefined || b.at > a.at) ? b : a

let weatherUrl = ''
let latest: Reading | undefined
let weather: Weather | undefined
let isDotfilesBehind = false
let isDotfilesUpdating = false

// セッションの応答に付く使用率は、他のセッションや端末で使った分が次の応答まで
// 反映されないので、/usage と同じ取得先からアカウント全体の値を取る。
const fetchUsage = async ($: EngineInterface) => {
  const authorization = await $.session.authorize()

  if (authorization?.kind !== 'bearer') {
    return undefined
  }

  try {
    const response = await $.http.fetch(USAGE_URL, {
      auth: authorization.handle,
      headers: { 'anthropic-beta': 'oauth-2025-04-20' },
    })

    return response.ok ? parseUsage(response.text) : undefined
  } catch {
    return undefined
  }
}

const share = async ($: EngineInterface, reading?: Reading) => {
  const stored = await $.store.get(USAGE_KEY).catch(() => undefined)
  const shared = isReading(stored) ? stored : undefined
  const newest = newer(newer(latest, shared), reading)

  if (newest === undefined) {
    return
  }
  if (newest !== latest) {
    latest = newest
    $.ui.invalidate('ui.render')
  }
  if (newest.at !== shared?.at) {
    await $.store.set(USAGE_KEY, newest).catch(() => undefined)
  }
}

const refreshUsage = async ($: EngineInterface, fallback: SessionRateLimit[] = []) => {
  const at = await $.clock.now()
  const limits = (await fetchUsage($)) ?? fallback

  await share($, limits.length > 0 ? { limits, at } : undefined)
}

const checkUsage = async ($: EngineInterface) => {
  await share($)

  if (latest !== undefined && (await $.clock.now()) - latest.at < MINUTE) {
    return
  }
  await refreshUsage($)
}

const loadWeather = async ($: EngineInterface) => {
  try {
    const response = await $.http.fetch(weatherUrl)
    weather = response.ok ? parseWeather(response.text) : undefined
  } catch {
    weather = undefined
  }
  $.ui.invalidate('ui.render')
}

const cacheHome = async ($: EngineInterface) => {
  const xdg = await $.env.get('XDG_CACHE_HOME')

  if (xdg) {
    return xdg
  }

  const home = await $.env.get('HOME')

  return home && `${home}/.cache`
}

const loadBehind = async ($: EngineInterface) => {
  const cache = await cacheHome($)
  const text = cache && (await $.fs.read(`${cache}/dotfiles-notify/count`).catch(() => undefined))
  const behind = text ? isBehind(text) : false

  if (behind !== isDotfilesBehind) {
    isDotfilesBehind = behind
    $.ui.invalidate('ui.render')
  }
}

const runDotfilesUpdate = async ($: EngineInterface) => {
  let output = ''

  try {
    const child = $.process.spawn({ argv: DOTFILES_UPDATE })

    for await (const { text } of child) {
      output += text
    }

    return { isUpdated: (await child.result).code === 0, output }
  } catch (error) {
    return { isUpdated: false, output: `${output}\n${error}` }
  }
}

const updateDotfiles = async ($: EngineInterface) => {
  isDotfilesUpdating = true
  $.ui.invalidate('ui.render')

  try {
    const { isUpdated, output } = await runDotfilesUpdate($)

    $.ui.log(
      isUpdated
        ? 'dotfiles を更新しました'
        : ['dotfiles の更新に失敗しました', ...output.trim().split('\n').slice(-FAILURE_LINES)].join('\n'),
    )
    await loadBehind($)
  } finally {
    isDotfilesUpdating = false
    $.ui.invalidate('ui.render')
  }
}

export const register: Register = (on, options) => {
  weatherUrl =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${options.latitude}&longitude=${options.longitude}` +
    '&current=temperature_2m,weather_code,is_day' +
    '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    '&timezone=auto&forecast_days=1'

  on('session.start', async ($, e, next) => {
    const started = await next(e)

    // 毎分の更新を分の変わり目に揃える。
    const now = await $.clock.now()
    const tick = () => {
      $.ui.invalidate('ui.render')
      void loadBehind($)
    }
    $.clock.after(MINUTE - (now % MINUTE), () => {
      tick()
      $.clock.every(MINUTE, tick)
    })
    // 使用率の確認は分の変わり目に揃えない。揃えると、どのセッションも同じ時刻に
    // 古いと判断して一斉に取りに行く。
    $.clock.every(MINUTE, () => void checkUsage($))
    $.clock.every(WEATHER_INTERVAL, () => void loadWeather($))
    await Promise.all([checkUsage($), loadWeather($), loadBehind($)])

    return started
  })

  on('session.measure', ($, e, next) => {
    if (e.changed.includes('rateLimits')) {
      const measured = WINDOWS.flatMap(kind => e.rateLimits.filter(limit => limit.kind === kind))

      void refreshUsage($, measured)
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) {
      return next(e)
    }

    const elements = $.ui.resolve(e)
    const { Box, Button, Text } = elements
    const now = new Date(await $.clock.now())

    // ターミナルは Svg を alt の文字で描くので、そこでだけ Box の背景色でバーを描く。
    const bar = (label: string, percentUsed: number) =>
      e.surface !== 'terminal' && 'Svg' in elements ? (
        <elements.Svg
          source={barSvg(percentUsed)}
          alt={`${label} ${Math.round(percentUsed)}%`}
          width={BAR_WIDTH}
          height={BAR_HEIGHT}
        />
      ) : (
        <Box width={8} height={1} backgroundColor="subtle">
          <Box
            width={`${Math.min(100, Math.round(percentUsed))}%`}
            height={1}
            backgroundColor={barColor(percentUsed)}
          />
        </Box>
      )

    return (
      <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="md">
        <Box flexDirection="row" alignItems="center" gap="md">
          {(latest?.limits ?? []).map(({ kind, percentUsed, resetsAt }) => {
            const label = LABELS[kind] ?? kind

            return (
              <Box flexDirection="row" alignItems="center" gap="xs">
                <Text dimColor>{label}</Text>
                {bar(label, percentUsed)}
                <Text tabular>{Math.round(percentUsed)}%</Text>
                {resetsAt && <Text dimColor>{formatReset(resetsAt, now)}</Text>}
              </Box>
            )
          })}
        </Box>
        <Box flexDirection="row" alignItems="center" gap="sm">
          {isDotfilesUpdating ? (
            <Text dimColor>dotfiles を更新中…</Text>
          ) : (
            isDotfilesBehind && (
              <Button
                key="dotfiles"
                label="dotfiles を更新"
                onPress={() => {
                  updateDotfiles($).catch(error => $.ui.log(String(error), { to: 'debug' }))
                }}
              />
            )
          )}
          <Text dimColor>{formatNow(now)}</Text>
          {weather && (
            <Box flexDirection="row" alignItems="center" gap="xs">
              <Text>
                {weatherEmoji(weather)} {Math.round(weather.temperature)}°
              </Text>
              <Text dimColor>
                {Math.round(weather.high)}°/{Math.round(weather.low)}°
              </Text>
              <Text dimColor>☂ {weather.rainChance}%</Text>
            </Box>
          )}
        </Box>
      </Box>
    )
  })
}
