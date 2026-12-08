/**
 * Europe-first priority for Dagens matcher fixture picking.
 * Higher = more preferred. Tuned for LiveScore CompN/Cnm/Snm labels
 * (and FotMob ids when those appear).
 */

const TOP_EURO_IDS: Record<number, number> = {
  // FotMob-style ids (kept for enrich paths / legacy)
  47: 100,
  87: 98,
  55: 97,
  54: 96,
  53: 95,
  57: 88,
  61: 87,
  42: 100,
  73: 94,
  10216: 90,
  48: 72,
}

const EURO_CCODES = new Set([
  'ENG',
  'ESP',
  'ITA',
  'GER',
  'FRA',
  'NED',
  'POR',
  'BEL',
  'SCO',
  'SWE',
  'NOR',
  'DEN',
  'FIN',
  'AUT',
  'SUI',
  'TUR',
  'GRE',
  'POL',
  'CZE',
  'CRO',
  'SRB',
  'ROU',
  'HUN',
  'UKR',
  'IRL',
  'WAL',
  'NIR',
  'ISL',
  'CYP',
  'BUL',
  'SVK',
  'SVN',
  'INT',
  'EUROPE',
  'ENGLAND',
  'SPAIN',
  'ITALY',
  'GERMANY',
  'FRANCE',
  'NETHERLANDS',
  'PORTUGAL',
  'BELGIUM',
  'SCOTLAND',
  'SWEDEN',
  'NORWAY',
  'DENMARK',
  'FINLAND',
  'AUSTRIA',
  'SWITZERLAND',
  'TURKEY',
  'GREECE',
  'POLAND',
  'CZECH REPUBLIC',
  'CROATIA',
  'SERBIA',
  'ROMANIA',
  'HUNGARY',
  'UKRAINE',
])

/** Hard-banned competitions — never appear in Dagens selection. */
const BAN_RE =
  /\b(efl trophy|papa john'?s?\s*trophy|football league trophy|afc champions(?:\s*league)?(?:\s*elite|\s*two)?|afc cup|afc champions league two|asian champions|u-?19|u-?21|u-?23|youth|women|liga f|a-liga women|womens|women'?s|reserves|friendl)/i

/** Soft-demote (low score) — lower leagues / non-EU. */
const DEMOTE_RE =
  /\b(concacaf|conmebol|libertadores|sudamericana|mls|liga mx|china|japan j1|k league|saudi|qatar|uae|egypt|botswana|jamaica|south africa|national league|isthmian|northern premier|southern league)/i

/** True if competition must never enter Dagens candidate/selected lists. */
export function isBannedCompetition(
  leagueName: string,
  competitionName = '',
  home = '',
  away = '',
): boolean {
  const blob = `${leagueName} ${competitionName} ${home} ${away}`
  if (BAN_RE.test(blob)) return true
  if (/\b(u19|u21|u23)\b/i.test(`${home} ${away}`)) return true
  return false
}

const UCL_RE =
  /champions league(?!\s*two)|uefa champions|^league stage$/i
const UEL_RE = /europa league(?!\s*conference)|uefa europa(?!\s*conference)/i
const UECL_RE = /conference league|europa conference/i
const BIG5_RE =
  /^(premier league|laliga|la liga|serie a|bundesliga|ligue 1)$/i
const TOP_EURO_LEAGUE_RE =
  /eredivisie|liga portugal|primeira liga|pro league|jupiler|scottish premiership|allsvenskan|eliteserien|superliga|süper lig|super lig|ekstraklasa|championship$/i
const EURO_CUP_RE =
  /\b(fa cup|efl cup|league cup|carabao|dfb.?pokal|copa del rey|coupe de france|coppa italia|taça|taca|svenska cupen|knvb.?beker)\b/i
const QUAL_RE =
  /world cup|em-kval|vm-kval|euro qual|nations league|qualification/i

function countryToken(countryCode: string): string {
  return (countryCode || '').trim().toUpperCase().replace(/_/g, ' ')
}

function isEuroCountry(countryCode: string): boolean {
  const c = countryToken(countryCode)
  if (!c) return false
  if (EURO_CCODES.has(c)) return true
  // LiveScore ccd sometimes "england" already uppercased above
  return false
}

/**
 * @param leagueId numeric id when known (FotMob or LiveScore Sid)
 * @param leagueName stage/league label (e.g. "League Stage", "Premier League")
 * @param countryCode LiveScore Ccd/Cnm or FotMob ccode
 * @param competitionName LiveScore CompN / Cnm when available (e.g. "Champions League")
 */
export function leaguePriority(
  leagueId: number,
  leagueName: string,
  countryCode: string,
  competitionName = '',
): number {
  const name = leagueName || ''
  const comp = competitionName || ''
  const blob = `${name} ${comp}`.trim()
  const country = countryToken(countryCode)

  if (isBannedCompetition(name, comp)) return 0
  if (DEMOTE_RE.test(blob) || DEMOTE_RE.test(country)) return 8

  if (TOP_EURO_IDS[leagueId] != null) return TOP_EURO_IDS[leagueId]

  if (UCL_RE.test(comp) || UCL_RE.test(name) || /champions-league/i.test(country))
    return 100
  if (UEL_RE.test(comp) || UEL_RE.test(name) || /europa-league/i.test(country))
    return 94
  if (UECL_RE.test(comp) || UECL_RE.test(name)) return 90

  if (BIG5_RE.test(name) || BIG5_RE.test(comp)) {
    // Avoid Egypt/Botswana "Premier League" etc.
    if (
      isEuroCountry(country) ||
      /england|spain|italy|germany|france/i.test(country) ||
      /england|spain|italy|germany|france/i.test(comp)
    ) {
      if (/premier league/i.test(blob) && /england/i.test(country + comp))
        return 99
      if (/la\s*liga/i.test(blob)) return 98
      if (/serie a/i.test(blob) && /italy/i.test(country + comp)) return 97
      if (/bundesliga/i.test(blob) && !/2|3\b/.test(blob)) return 96
      if (/ligue 1/i.test(blob)) return 95
    }
  }

  if (TOP_EURO_LEAGUE_RE.test(name) || TOP_EURO_LEAGUE_RE.test(comp)) {
    if (/championship/i.test(blob) && /england/i.test(country + comp)) return 72
    if (isEuroCountry(country) || /europe/i.test(country)) return 85
  }

  if (EURO_CUP_RE.test(blob) && isEuroCountry(country)) return 78
  if (QUAL_RE.test(blob) && (isEuroCountry(country) || /int|uefa|europe/i.test(country)))
    return 82

  if (isEuroCountry(country)) {
    if (/2|b\b|segunda|superettan|serie b|championship/i.test(blob)) return 58
    return 52
  }

  if (QUAL_RE.test(blob)) return 35
  return 10
}

export function isEuropeanFocus(
  leagueId: number,
  leagueName: string,
  countryCode: string,
  competitionName = '',
): boolean {
  return (
    leaguePriority(leagueId, leagueName, countryCode, competitionName) >= 50
  )
}
