/** A collection offers each exact URI once, at its first position. Revisions remain distinct. */
export function resolveMembers<T>(uris: readonly string[], lookup: (uri: string) => T | undefined) {
  const entries: T[] = []
  const unavailable: string[] = []
  for (const uri of new Set(uris)) {
    const entry = lookup(uri)
    if (entry === undefined) unavailable.push(uri)
    else entries.push(entry)
  }
  return { entries, unavailable }
}
