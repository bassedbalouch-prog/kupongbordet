/** Normalize team names for H2H / FotMob matching across draws. */
export function normalizeTeam(name: string): string {
  let s = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  // Common aliases before stripping tokens
  const aliases: [RegExp, string][] = [
    [/\bman(?:chester)?\s*city\b/g, 'mancity'],
    [/\bman(?:chester)?\s*utd\b|\bman(?:chester)?\s*united\b|\bman\s*u\b/g, 'manutd'],
    [/\bspurs\b|\btottenham\s*hotspur\b/g, 'tottenham'],
    [/\bwolverhampton(?:\s*wanderers)?\b|\bwolves\b/g, 'wolves'],
    [/\bbrighton(?:\s*&\s*hove\s*albion)?\b/g, 'brighton'],
    [/\bnottingham\s*forest\b|\bnott(?:ingham)?\s*forest\b/g, 'nottinghamforest'],
    [/\bnewcastle\s*united\b/g, 'newcastle'],
    [/\bwest\s*ham(?:\s*united)?\b/g, 'westham'],
    [/\bcrystal\s*palace\b/g, 'crystalpalace'],
    [/\bat(?:letico|lético)\s*madrid\b/g, 'atleticomadrid'],
    [/\breal\s*sociedad\b/g, 'realsociedad'],
    [/\bbayer\s*(?:04\s*)?leverkusen\b|\bleverkusen\b/g, 'leverkusen'],
    [/\bborussia\s*dortmund\b|\bdortmund\b/g, 'dortmund'],
    [/\bbc\s*ko(?:e|ö)ln\b|\bkoln\b|\bkoeln\b/g, 'koln'],
    [/\binter(?:nazionale)?(?:\s*milano)?\b/g, 'inter'],
    [/\bac\s*milan\b|\bmilan\b/g, 'milan'],
    [/\bpsv(?:\s*eindhoven)?\b/g, 'psv'],
    [/\bajax(?:\s*amsterdam)?\b/g, 'ajax'],
    [/\bfc\s*k(?:o|ö)penhamn\b|\bfc\s*copenhagen\b|\bkobenhavn\b/g, 'kobenhavn'],
    [/\bhammarby(?:\s*if)?\b/g, 'hammarby'],
    [/\bdjurg(?:arden|årdens?\s*if)?\b/g, 'djurgarden'],
    [/\bifk\s*goteborg\b|\bifk\s*göteborg\b/g, 'ifkgoteborg'],
  ]
  for (const [re, rep] of aliases) s = s.replace(re, rep)

  return s
    .replace(/\b(fc|afc|cf|fk|if|bk|sk|ff|sc|ac|as|ssc|united|city|hotspur|wanderers)\b/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim()
}

export function flipSign(sign: '1' | 'X' | '2'): '1' | 'X' | '2' {
  if (sign === '1') return '2'
  if (sign === '2') return '1'
  return 'X'
}

/** Fuzzy team equality after normalize. */
export function teamsMatch(a: string, b: string): boolean {
  const na = normalizeTeam(a)
  const nb = normalizeTeam(b)
  if (!na || !nb) return false
  if (na === nb) return true
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na)))
    return true
  return false
}
