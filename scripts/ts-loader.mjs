export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context)
  } catch (err) {
    if (
      specifier.startsWith('.') &&
      !specifier.endsWith('.ts') &&
      !specifier.endsWith('.tsx') &&
      !specifier.endsWith('.mjs') &&
      !specifier.endsWith('.js')
    ) {
      try {
        return await nextResolve(specifier + '.ts', context)
      } catch {
        return await nextResolve(specifier + '.tsx', context)
      }
    }
    throw err
  }
}
