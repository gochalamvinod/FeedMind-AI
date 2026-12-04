import React, { useState } from 'react'
import { toast } from 'react-toastify'
import {
  BsSearch,
  BsBoxArrowUpRight,
  BsStars,
  BsBookmark,
  BsBookmarkFill,
  BsLightningCharge
} from 'react-icons/bs'
import {
  searchArticles,
  addBookmark,
  removeBookmark,
  getArticleSummary,
  extractErrorMessage
} from '../services/api'
import LoadingSpinner from '../components/common/LoadingSpinner'
import ArticleSummaryModal from '../components/common/ArticleSummaryModal'
import { formatShortDate, formatScorePercent, truncateText } from '../utils/helpers'

const SEARCH_CATEGORIES = [
  'All',
  'AI & Engineering',
  'Technology',
  'Engineering',
  'Science & Space',
  'Security',
  'Climate',
  'general'
]

const Search = () => {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [fromDate, setFromDate] = useState('')
  const [loading, setLoading] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const [results, setResults] = useState([])
  const [meta, setMeta] = useState({ tookMs: null, degraded: false })

  const [summaryModal, setSummaryModal] = useState({
    show: false,
    loading: false,
    data: null,
    error: null
  })

  const runSearch = async (e) => {
    if (e) e.preventDefault()
    if (!query.trim()) {
      toast.error('Enter a semantic search query')
      return
    }

    try {
      setLoading(true)
      setHasSearched(true)
      const params = { q: query.trim() }
      if (category && category !== 'All') params.category = category
      if (fromDate) params.from = fromDate

      const res = await searchArticles(params)
      setResults(res.data?.results || [])
      setMeta({
        tookMs: res.data?.tookMs ?? null,
        degraded: Boolean(res.data?.degraded)
      })
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Semantic search failed'))
    } finally {
      setLoading(false)
    }
  }

  const handleToggleBookmark = async (article) => {
    try {
      if (article.isBookmarked) {
        await removeBookmark(article._id)
        setResults((prev) =>
          prev.map((r) =>
            r.article._id === article._id
              ? { ...r, article: { ...r.article, isBookmarked: false } }
              : r
          )
        )
        toast.info('Removed from bookmarks')
      } else {
        await addBookmark(article._id)
        setResults((prev) =>
          prev.map((r) =>
            r.article._id === article._id
              ? { ...r, article: { ...r.article, isBookmarked: true } }
              : r
          )
        )
        toast.success('Bookmarked')
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Bookmark update failed'))
    }
  }

  const handleOpenSummary = async (article) => {
    setSummaryModal({ show: true, loading: true, data: null, error: null })
    try {
      const res = await getArticleSummary(article._id)
      setSummaryModal({ show: true, loading: false, data: res.data, error: null })
    } catch (err) {
      setSummaryModal({
        show: true,
        loading: false,
        data: null,
        error: extractErrorMessage(err, 'Summary failed')
      })
    }
  }

  return (
    <div>
      <div className="mb-4">
        <h4 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
          <BsSearch className="text-primary" />
          <span>Semantic Vector Search</span>
        </h4>
        <p className="text-muted mb-0 small">
          Search across article chunks in ChromaDB using 768-dimensional embeddings, category tags, and date filters.
        </p>
      </div>

      {/* Search Form */}
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-body">
          <form onSubmit={runSearch} className="row g-3 align-items-end">
            <div className="col-12 col-md-5">
              <label htmlFor="search-query" className="form-label small fw-semibold text-secondary">
                Meaning / Query
              </label>
              <input
                type="text"
                id="search-query"
                className="form-control"
                placeholder="e.g., reducing memory usage in vector search with Matryoshka embeddings"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="search-query-input"
              />
            </div>

            <div className="col-6 col-md-3">
              <label htmlFor="search-category" className="form-label small fw-semibold text-secondary">
                Category
              </label>
              <select
                id="search-category"
                className="form-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                data-testid="search-category-select"
              >
                {SEARCH_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-6 col-md-2">
              <label htmlFor="search-from" className="form-label small fw-semibold text-secondary">
                Published From
              </label>
              <input
                type="date"
                id="search-from"
                className="form-control"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                data-testid="search-from-input"
              />
            </div>

            <div className="col-12 col-md-2 d-grid">
              <button
                type="submit"
                className="btn btn-primary d-flex align-items-center justify-content-center gap-2"
                disabled={loading}
                data-testid="search-submit-btn"
              >
                <BsSearch size={14} />
                <span>{loading ? 'Searching...' : 'Search'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Results Header */}
      {hasSearched && !loading && (
        <div className="d-flex flex-wrap justify-content-between align-items-center mb-3">
          <span className="small text-muted fw-medium" data-testid="search-results-count">
            Found {results.length} matching article{results.length === 1 ? '' : 's'}
          </span>
          {meta.tookMs !== null && (
            <span className="badge bg-success-subtle text-success border border-success-subtle d-inline-flex align-items-center gap-1">
              <BsLightningCharge size={12} /> {meta.tookMs} ms
              {meta.degraded ? ' (keyword fallback)' : ' (ChromaDB)'}
            </span>
          )}
        </div>
      )}

      {/* Results */}
      {loading ? (
        <LoadingSpinner message="Searching ChromaDB vectors..." />
      ) : hasSearched && results.length === 0 ? (
        <div className="card border-0 shadow-sm text-center py-5" data-testid="search-empty-state">
          <div className="card-body">
            <h5 className="fw-semibold text-dark mb-1">No matching articles found</h5>
            <p className="text-muted small mb-0">
              Try broadening your query or clearing category/date filters.
            </p>
          </div>
        </div>
      ) : (
        <div className="d-flex flex-column gap-3" data-testid="search-results-list">
          {results.map(({ article, score, matchedChunk }, idx) => (
            <div key={`${article._id}-${idx}`} className="card border-0 shadow-sm mb-0" data-testid="search-result-card">
              <div className="card-body">
                <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                  <div className="d-flex flex-wrap align-items-center gap-2">
                    <span className="badge bg-success-subtle text-success">{article.category}</span>
                    {article.sourceName && (
                      <span className="badge bg-light text-dark border">{article.sourceName}</span>
                    )}
                    <small className="text-muted">{formatShortDate(article.publishedAt)}</small>
                  </div>
                  {formatScorePercent(score) && (
                    <span className="score-badge">{formatScorePercent(score)} similarity</span>
                  )}
                </div>

                <h6 className="fw-bold text-dark mb-2">
                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-dark text-decoration-none"
                  >
                    {article.title}
                  </a>
                </h6>

                <div className="p-2 px-3 bg-light rounded border-start border-3 border-success small text-secondary mb-3">
                  {truncateText(matchedChunk, 280)}
                </div>

                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                      onClick={() => handleOpenSummary(article)}
                    >
                      <BsStars size={13} /> Summarize
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                        article.isBookmarked ? 'btn-success' : 'btn-outline-secondary'
                      }`}
                      onClick={() => handleToggleBookmark(article)}
                    >
                      {article.isBookmarked ? <BsBookmarkFill size={13} /> : <BsBookmark size={13} />}
                      <span>{article.isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                    </button>
                  </div>

                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-link btn-sm text-decoration-none p-0 d-inline-flex align-items-center gap-1"
                  >
                    <span>Read Original</span>
                    <BsBoxArrowUpRight size={11} />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ArticleSummaryModal
        show={summaryModal.show}
        loading={summaryModal.loading}
        data={summaryModal.data}
        error={summaryModal.error}
        onClose={() => setSummaryModal({ show: false, loading: false, data: null, error: null })}
      />
    </div>
  )
}

export default Search
