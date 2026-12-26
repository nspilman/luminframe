/** True when every character of `query` appears in `text`, in order, ignoring case. */
export function subsequenceMatch(query: string, text: string): boolean {
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  let qi = 0
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++
  }
  return qi === q.length
}

export function textMatchesQuery(query: string, name: string, blurb: string): boolean {
  const q = query.trim()
  if (q === '') return true
  return subsequenceMatch(q, name) || subsequenceMatch(q, blurb)
}

/** Preserve curator order for ties, including a browse with no query. */
export function effectNameRank(name: string, term: string): number {
  const lower = name.toLowerCase()
  return lower === term ? 0 : lower.startsWith(term) ? 1 : lower.includes(term) ? 2 : 3
}
