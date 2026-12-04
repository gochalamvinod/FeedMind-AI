import React, { useState, useEffect, useCallback } from 'react'
import { toast } from 'react-toastify'
import {
  BsNewspaper,
  BsBookmark,
  BsBookmarkFill,
  BsStars,
  BsBoxArrowUpRight,
  BsExclamationTriangleFill,
  BsPlusLg,
  BsSliders
} from 'react-icons/bs'
import {
  getFeed,
  addBookmark,
  removeBookmark,
  getArticleSummary,
  extractErrorMessage
} from '../services/api'
import { useAuth } from '../context/AuthContext'
import LoadingSpinner from '../components/common/LoadingSpinner'
import ArticleSummaryModal from '../components/common/ArticleSummaryModal'
import {
  formatShortDate,
  truncateText,
  formatScorePercent,
  SUGGESTED_TOPICS
} from '../utils/helpers'

const Feed = () => {
  const { user, updateUserPreferences } = useAuth()
  const [loading, setLoading] = useState(true)
  const [articles, setArticles] = useState([])
  const [categories, setCategories] = useState(['All'])
  const [selectedCategory, setSelectedCategory] = useState('All')
  const [personalized, setPersonalized] = useState(false)
  const [degraded, setDegraded] = useState(false)

  const [topicsInput, setTopicsInput] = useState('')
  const [editingTopics, setEditingTopics] = useState(false)
  const [savingTopics, setSavingTopics] = useState(false)

  const [summaryModal, setSummaryModal] = useState({
    show: false,
    loading: false,
    data: null,
    error: null
  })

  const loadFeed = useCallback(async (category = selectedCategory) => {
    try {
      setLoading(true)
      const params = { page: 1, limit: 30 }
      if (category && category !== 'All') {
        params.category = category
      }
      const res = await getFeed(params)
      const list = res.data?.articles || []
      setArticles(list)
      setPersonalized(Boolean(res.data?.personalized))
      setDegraded(Boolean(res.data?.degraded))

      if (category === 'All') {
        const dynamicCats = Array.from(new Set(list.map((a) => a.category).filter(Boolean)))
        setCategories(['All', ...dynamicCats])
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load feed'))
    } finally {
      setLoading(false)
    }
  }, [selectedCategory])

  useEffect(() => {
    loadFeed(selectedCategory)
  }, [selectedCategory, loadFeed])

  const handleToggleTopic = async (topic) => {
    const current = Array.isArray(user?.followedTopics) ? user.followedTopics : []
    const next = current.includes(topic)
      ? current.filter((t) => t !== topic)
      : [...current, topic]

    setSavingTopics(true)
    const res = await updateUserPreferences(next)
    setSavingTopics(false)
    if (res.success) {
      toast.success('Updated followed topics')
      loadFeed(selectedCategory)
    } else {
      toast.error(res.error)
    }
  }

  const handleAddCustomTopic = async (e) => {
    e.preventDefault()
    const clean = topicsInput.trim()
    if (!clean) return
    const current = Array.isArray(user?.followedTopics) ? user.followedTopics : []
    if (current.includes(clean)) {
      setTopicsInput('')
      return
    }
    setSavingTopics(true)
    const res = await updateUserPreferences([...current, clean])
    setSavingTopics(false)
    if (res.success) {
      setTopicsInput('')
      toast.success(`Following "${clean}"`)
      loadFeed(selectedCategory)
    } else {
      toast.error(res.error)
    }
  }

  const handleToggleBookmark = async (article) => {
    const id = article._id
    try {
      if (article.isBookmarked) {
        await removeBookmark(id)
        setArticles((prev) =>
          prev.map((a) => (a._id === id ? { ...a, isBookmarked: false } : a))
        )
        toast.info('Removed from bookmarks')
      } else {
        await addBookmark(id)
        setArticles((prev) =>
          prev.map((a) => (a._id === id ? { ...a, isBookmarked: true } : a))
        )
        toast.success('Article bookmarked')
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
        error: extractErrorMessage(err, 'Failed to summarize article')
      })
    }
  }

  const followedTopics = Array.isArray(user?.followedTopics) ? user.followedTopics : []
  const topicOptions = Array.from(new Set([...SUGGESTED_TOPICS, ...followedTopics]))

  return (
    <div>
      {/* Header */}
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
        <div>
          <h4 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
            <BsNewspaper className="text-primary" />
            <span>Personalized Content Feed</span>
          </h4>
          <p className="text-muted mb-0 small">
            {personalized
              ? 'Ranked by semantic similarity to your followed topics and bookmarked articles'
              : 'Showing latest aggregated stories — follow topics below to personalize your ranking'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-outline-primary btn-sm d-flex align-items-center gap-2"
          onClick={() => setEditingTopics((prev) => !prev)}
          data-testid="toggle-topics-editor-btn"
        >
          <BsSliders />
          <span>{editingTopics ? 'Hide Topics' : `Followed Topics (${followedTopics.length})`}</span>
        </button>
      </div>

      {/* Resilient AI Degradation Notice */}
      {degraded && (
        <div
          className="alert alert-warning d-flex align-items-center gap-2 py-2 mb-3"
          role="status"
          data-testid="feed-degraded-banner"
        >
          <BsExclamationTriangleFill className="flex-shrink-0" />
          <span className="small">
            AI ranking service is temporarily degraded — showing resilient keyword &amp; recency ranking.
          </span>
        </div>
      )}

      {/* Topics Editor */}
      {editingTopics && (
        <div className="card border-0 shadow-sm mb-4" data-testid="topics-editor-card">
          <div className="card-body">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <h6 className="fw-bold mb-0 text-dark">Manage Followed Topics</h6>
              {savingTopics && <span className="small text-muted">Saving...</span>}
            </div>
            <div className="d-flex flex-wrap gap-2 mb-3">
              {topicOptions.map((topic) => (
                <button
                  type="button"
                  key={topic}
                  className={`topic-pill ${followedTopics.includes(topic) ? 'active' : ''}`}
                  onClick={() => handleToggleTopic(topic)}
                  disabled={savingTopics}
                >
                  {topic}
                </button>
              ))}
            </div>

            <form className="d-flex gap-2" onSubmit={handleAddCustomTopic} style={{ maxWidth: '420px' }}>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Add custom topic (e.g., Quantum Computing)..."
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                data-testid="custom-topic-input"
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1"
                disabled={savingTopics}
                data-testid="add-topic-btn"
              >
                <BsPlusLg size={12} /> Add
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Category Filter Bar */}
      <div className="d-flex flex-wrap gap-2 mb-4" data-testid="feed-category-filters">
        {categories.map((cat) => (
          <button
            type="button"
            key={cat}
            className={`topic-pill ${selectedCategory === cat ? 'active' : ''}`}
            onClick={() => setSelectedCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Article List */}
      {loading ? (
        <LoadingSpinner message="Loading personalized feed..." />
      ) : articles.length === 0 ? (
        <div className="card border-0 shadow-sm text-center py-5">
          <div className="card-body">
            <h5 className="fw-semibold text-dark mb-1">No articles available yet</h5>
            <p className="text-muted small mb-0">
              Ask an administrator to add or fetch an RSS/API source from the Admin Console.
            </p>
          </div>
        </div>
      ) : (
        <div className="row g-3" data-testid="feed-article-list">
          {articles.map((article) => {
            const matchPct = personalized ? formatScorePercent(article.relevanceScore) : null

            return (
              <div key={article._id} className="col-12 col-lg-6">
                <div className="card border-0 shadow-sm h-100" data-testid="feed-article-card">
                  <div className="card-body d-flex flex-column">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                      <div className="d-flex flex-wrap gap-2 align-items-center">
                        <span className="badge bg-success-subtle text-success border border-success-subtle">
                          {article.category || 'general'}
                        </span>
                        {article.sourceName && (
                          <span className="badge bg-light text-dark border">{article.sourceName}</span>
                        )}
                        <small className="text-muted">{formatShortDate(article.publishedAt)}</small>
                      </div>

                      {matchPct && (
                        <span className="score-badge flex-shrink-0" title="Personalized relevance score">
                          {matchPct} match
                        </span>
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

                    <p className="text-secondary small flex-grow-1 mb-3">
                      {truncateText(article.summary || article.cleanContent, 220)}
                    </p>

                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top">
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => handleOpenSummary(article)}
                          data-testid="summarize-article-btn"
                        >
                          <BsStars size={13} />
                          <span>Summarize</span>
                        </button>

                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center gap-1 ${
                            article.isBookmarked ? 'btn-success' : 'btn-outline-secondary'
                          }`}
                          onClick={() => handleToggleBookmark(article)}
                          data-testid="bookmark-toggle-btn"
                        >
                          {article.isBookmarked ? <BsBookmarkFill size={13} /> : <BsBookmark size={13} />}
                          <span>{article.isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                        </button>
                      </div>

                      <a
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-link btn-sm text-decoration-none text-primary d-inline-flex align-items-center gap-1 p-0"
                      >
                        <span>Original</span>
                        <BsBoxArrowUpRight size={11} />
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            )
          })}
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

export default Feed
