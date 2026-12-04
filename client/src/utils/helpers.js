export function formatDateTime(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export function formatShortDate(value) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

export function truncateText(text, maxLen = 220) {
  const clean = String(text || '').trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen).trim()}...`
}

export function formatScorePercent(score) {
  if (typeof score !== 'number' || Number.isNaN(score)) return null
  const clamped = Math.max(0, Math.min(1, score))
  return `${Math.round(clamped * 100)}%`
}

export function resolveArticleTarget(item) {
  const rawUrl = String(item?.url || '').trim()
  const articleId = item?.articleId || item?._id
  const isSameOrigin =
    typeof window !== 'undefined' &&
    Boolean(window.location?.origin) &&
    rawUrl.startsWith(window.location.origin)
  const isLocal =
    !rawUrl ||
    rawUrl.startsWith('/') ||
    isSameOrigin ||
    /\/doc\/[a-f0-9]{24}$/i.test(rawUrl) ||
    /^https?:\/\/localhost(?::\d+)?/i.test(rawUrl) ||
    /feedmind\.local/i.test(rawUrl) ||
    /seed\.feedmind\.ai/i.test(rawUrl)

  if (isLocal) {
    return {
      isLocal: true,
      to: articleId ? `/doc/${articleId}` : '/'
    }
  }
  return { isLocal: false, href: rawUrl }
}

export const SUGGESTED_TOPICS = [
  'AI & Engineering',
  'Technology',
  'Engineering',
  'Science & Space',
  'Security',
  'Climate',
  'LangChain',
  'ChromaDB'
]
