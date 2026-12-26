import { isRoundReadyToLearn } from './learn'
import { loadLearnedDraws } from './storage'
import type { Draw, Product } from './types'

export type AppAlert = {
  id: string
  tone: 'warn' | 'info' | 'ok'
  title: string
  body: string
  action?: 'learn' | 'autopilot' | 'product'
}

function hoursUntil(iso: string): number | null {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return (t - Date.now()) / 3_600_000
}

export function buildAlerts(opts: {
  draw: Draw
  product: Product
  intelState: 'idle' | 'loading' | 'ready' | 'error'
  loadState: 'loading' | 'live' | 'sample'
}): AppAlert[] {
  const { draw, intelState, loadState } = opts
  const alerts: AppAlert[] = []
  const learned = loadLearnedDraws()
  const learnKey = `${draw.product}:${draw.drawNumber}`

  if (loadState === 'loading' || intelState === 'loading') {
    alerts.push({
      id: 'loading',
      tone: 'info',
      title: 'Hämtar underlag…',
      body: 'Svenska Spel och FotMob laddas. Autopilot väntar tills det är klart.',
    })
  }

  const hrs = draw.closeTime ? hoursUntil(draw.closeTime) : null
  if (
    draw.drawState === 'Open' &&
    hrs != null &&
    hrs > 0 &&
    hrs <= 6
  ) {
    const label =
      hrs < 1
        ? `${Math.max(1, Math.round(hrs * 60))} min`
        : `${hrs.toFixed(1).replace('.', ',')} tim`
    alerts.push({
      id: 'closing',
      tone: 'warn',
      title: 'Spelstopp snart',
      body: `Cirka ${label} kvar. Bygg kupongen nu — ramen + övertygelsevikter i ett steg.`,
      action: 'autopilot',
    })
  } else if (draw.drawState === 'Closed') {
    alerts.push({
      id: 'closed',
      tone: 'info',
      title: 'Omgången är stängd',
      body: 'Bra läge att spegla facit till minne när resultaten trillar in.',
      action: 'learn',
    })
  }

  if (isRoundReadyToLearn(draw) && !learned.includes(learnKey)) {
    alerts.push({
      id: 'facit',
      tone: 'ok',
      title: 'Facit redo att lära',
      body: 'Spara resultaten till minne och träffstatistik — ett tryck.',
      action: 'learn',
    })
  }

  if (intelState === 'ready') {
    const missing = draw.matches.filter(
      (m) =>
        m.status !== 'finished' &&
        (!m.intel ||
          (!m.intel.liveEventId && m.intel.fotmobMatchId == null)),
    )
    if (missing.length > 0) {
      alerts.push({
        id: 'fotmob-miss',
        tone: 'warn',
        title:
          missing.length === 1
            ? 'En match saknar LiveScore/FotMob'
            : `${missing.length} matcher saknar LiveScore/FotMob`,
        body: missing
          .slice(0, 3)
          .map((m) => `${String(m.nr).padStart(2, '0')} ${m.home}–${m.away}`)
          .join(' · ') +
          (missing.length > 3 ? ' …' : '') +
          '. Tipsen använder H2H från appminnet där frånvaro saknas.',
      })
    }
  } else if (intelState === 'error') {
    alerts.push({
      id: 'fotmob-err',
      tone: 'warn',
      title: 'LiveScore/FotMob svarade inte',
      body: 'Tipsen kör på H2H/minne tills underlaget är tillbaka.',
    })
  }

  return alerts.slice(0, 4)
}
