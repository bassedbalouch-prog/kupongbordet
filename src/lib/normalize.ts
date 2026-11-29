/** Normalize team names for H2H matching across draws. */
export function normalizeTeam(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(fc|afc|cf|fk|if|bk|sk|ff|united|city)\b/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim()
}

export function flipSign(sign: '1' | 'X' | '2'): '1' | 'X' | '2' {
  if (sign === '1') return '2'
  if (sign === '2') return '1'
  return 'X'
}
