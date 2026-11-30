/**
 * Europe-first priority for Dagens matcher fixture picking.
 * Higher = more preferred. Non-Europe gets low weight unless it's
 * international qualifiers / finals played today.
 */

const TOP_EURO: Record<number, number> = {
  // Big-5 + Nordic + Benelux top flights (FotMob ids)
  47: 100, // Premier League
  87: 98, // LaLiga
  55: 97, // Serie A
  54: 96, // Bundesliga
  53: 95, // Ligue 1
  57: 88, // Eredivisie
  61: 87, // Liga Portugal
  42: 86, // Champions League
  73: 85, // Europa League
  10216: 84, // Conference League
  48: 80, // Championship
  140: 78, // Allsvenskan
  59: 76, // Eliteserien
  46: 75, // Superligaen / Danish
  67: 74, // often Allsvenskan alt
  71: 73, // Portuguese alt / Scottish etc.
  1000001862: 82, // Süper Lig
  1000002333: 70, // Serie B
  1000007645: 72, // LaLiga2
  185: 68, // Liga Portugal 2
  197: 65, // Polish I Liga / Ekstraklasa-ish
  937879: 74, // Ekstraklasa
  935487: 75, // Superligaen
  938428: 70, // Romanian Superliga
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
  'RUS',
  'IRL',
  'WAL',
  'NIR',
  'ISL',
  'CYP',
  'BUL',
  'SVK',
  'SVN',
  'BIH',
  'ALB',
  'MKD',
  'MNE',
  'LUX',
  'EST',
  'LVA',
  'LTU',
  'INT', // UEFA competitions often INT
])

const CUP_RE =
  /champions league|europa league|conference|cup|pokal|copa|coupe|svenska cupen|fa cup|efl|league cup|dfb|coppa|taça|taca/i

const QUAL_RE = /world cup|em-kval|vm-kval|euro qual|world cup qual|qualification|nations league/i

export function leaguePriority(
  leagueId: number,
  leagueName: string,
  countryCode: string,
): number {
  if (TOP_EURO[leagueId] != null) return TOP_EURO[leagueId]
  const name = leagueName || ''
  if (CUP_RE.test(name) && EURO_CCODES.has(countryCode)) return 83
  if (QUAL_RE.test(name) && (countryCode === 'INT' || EURO_CCODES.has(countryCode)))
    return 81
  if (EURO_CCODES.has(countryCode)) {
    if (/2|b\b|segunda|championship|superettan/i.test(name)) return 60
    return 55
  }
  if (QUAL_RE.test(name)) return 40
  return 10
}

export function isEuropeanFocus(
  leagueId: number,
  leagueName: string,
  countryCode: string,
): boolean {
  return leaguePriority(leagueId, leagueName, countryCode) >= 40
}
