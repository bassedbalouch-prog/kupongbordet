import { buildFootballContext } from './football'
import type { MatchRow, TipDecision } from './types'

/**
 * One plain-Swedish sentence: why this tip — no jargon dump.
 */
export function plainWhy(decision: TipDecision, match?: MatchRow): string {
  const frame = decision.frame.join('')
  // Never label sole X as Spik — even if a stale decision.kind says so
  const isSpik =
    decision.kind === 'spik' &&
    decision.frame.length === 1 &&
    (decision.frame[0] === '1' || decision.frame[0] === '2')
  const kind = isSpik
    ? `Spik ${frame}`
    : decision.frame.length === 2 ||
        (decision.frame.length === 1 && decision.frame[0] === 'X')
      ? `Halv ${frame}`
      : decision.kind === 'halvgardering'
        ? `Halv ${frame}`
        : `Hel ${frame}`

  // Prefer the last decision-driving step, cleaned up
  const drive = [...decision.steps]
    .reverse()
    .find(
      (s) =>
        /Halvgardering|Helgardering|Spik |Osäkerhet|Skade|Frånvaro|H2H|form|Ankare|gardering|Kalibrering|derby|cup|streak|Vila|rival|minnet|sparad form|appminnet/i.test(
          s,
        ) && !/odds används inte|Folkstreck visas/i.test(s),
    )

  if (drive) {
    let t = drive
      .replace(/\(Odds påverkar inte\.\)/gi, '')
      .replace(/Hellre gardering än ensam spik\./gi, '')
      .replace(/\s+/g, ' ')
      .trim()
    // Shorten long lists of names
    t = t.replace(/: ([A-Za-zÀ-ÿ'.\-]+(?:, [A-Za-zÀ-ÿ'.\-]+){2,})/g, (_m, names: string) => {
      const parts = names.split(', ')
      return `: ${parts.slice(0, 2).join(', ')}${parts.length > 2 ? ' m.fl.' : ''}`
    })
    if (t.length > 140) t = `${t.slice(0, 137)}…`
    if (!/^(Spik|Halv|Hel|Halvgardering|Helgardering)/i.test(t)) {
      return `${kind}: ${t}`
    }
    return t
  }

  if (decision.memoryInfluence === 'broke_spike') {
    return `${kind} — H2H bröt en spik mot ${decision.favorite}.`
  }
  if (decision.memoryInfluence === 'confirmed') {
    return `${kind} — H2H stöder ${decision.favorite}.`
  }
  if (match) {
    const fb = buildFootballContext(match)
    if (fb.rivalry) return `${kind} — derby/rivalitet, bred gardering.`
    if (fb.leagueTier === 'cup') return `${kind} — cupkontext, mer skrällrisk.`
    if (fb.streakHome.length >= 3 || fb.streakAway.length >= 3) {
      return `${kind} — formstreak väger in.`
    }
  }
  if (match?.intel?.injuries?.some((i) => i.severity === 'out')) {
    return `${kind} — skadeunderlag från FotMob väger in.`
  }
  return `${kind} utifrån H2H/minne och FotMob.`
}

/** Compact chip labels for the card header. */
export function whyChips(decision: TipDecision, match?: MatchRow): string[] {
  const chips: string[] = []
  if (decision.memoryInfluence === 'confirmed') chips.push('H2H stöder')
  if (decision.memoryInfluence === 'broke_spike') chips.push('H2H bryter')
  if (decision.steps.some((s) => /senast i minnet|sparad form/.test(s)))
    chips.push('Minne')
  if (match) {
    const fb = buildFootballContext(match)
    if (fb.rivalry) chips.push('Derby')
    if (fb.leagueTier === 'cup') chips.push('Cup')
    if (fb.streakHome.length >= 3 || fb.streakAway.length >= 3) chips.push('Streak')
    if (fb.restLean) chips.push('Vila')
  }
  if (match?.intel?.injuries?.some((i) => i.severity === 'out' || i.severity === 'doubt'))
    chips.push('Skador')
  if (decision.steps.some((s) => /frånvarodata saknas|Skade-\/frånvarodata saknas/i.test(s)))
    chips.push('H2H-reserv')
  if (
    match?.status !== 'finished' &&
    !match?.intel?.liveEventId &&
    match?.intel?.fotmobMatchId == null
  ) {
    chips.push('Saknar underlag')
  }
  return chips.slice(0, 4)
}
