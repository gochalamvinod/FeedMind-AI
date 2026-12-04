import React, { useState, useEffect, useCallback } from 'react'
import { toast } from 'react-toastify'
import {
  BsBookmarkStar,
  BsTrash3,
  BsBoxArrowUpRight,
  BsStars,
  BsPlusLg
} from 'react-icons/bs'
import {
  getBookmarks,
  removeBookmark,
  getArticleSummary,
  extractErrorMessage
} from '../services/api'
import { useAuth } from '../context/AuthContext'
import LoadingSpinner from '../components/common/LoadingSpinner'
import ArticleSummaryModal from '../components/common/ArticleSummaryModal'
import { formatShortDate, truncateText, SUGGESTED_TOPICS } from '../utils/helpers'

const Bookmarks = () => {
  const { user, updateUserPreferences } = useAuth()
  const [loading, setLoading] = useState(true)
  const [bookmarks, setBookmarks] = useState([])
  const [customTopic, setCustomTopic] = useState('')
  const [savingTopics, setSavingTopics] = useState(false)

  const [summaryModal, setSummaryModal] = useState({
    show: false,
    loading: false,
    data: null,
    error: null
  })

  const loadBookmarks = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getBookmarks()
      setBookmarks(res.data?.bookmarks || [])
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load bookmarks'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadBookmarks()
  }, [loadBookmarks])

  const handleRemoveBookmark = async (articleId) => {
    try {
      await removeBookmark(articleId)
      setBookmarks((prev) =>
        prev.filter((b) => String(b.article?._id || b.articleId) !== String(articleId))
      )
      toast.info('Bookmark removed')
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to remove bookmark'))
    }
  }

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
    } else {
      toast.error(res.error)
    }
  }

  const handleAddTopic = async (e) => {
    e.preventDefault()
    const clean = customTopic.trim()
    if (!clean) return
    const current = Array.isArray(user?.followedTopics) ? user.followedTopics : []
    if (current.includes(clean)) {
      setCustomTopic('')
      return
    }
    setSavingTopics(true)
    const res = await updateUserPreferences([...current, clean])
    setSavingTopics(false)
    if (res.success) {
      setCustomTopic('')
      toast.success(`Following "${clean}"`)
    } else {
      toast.error(res.error)
    }
  }

  const handleOpenSummary = async (articleId) => {
    setSummaryModal({ show: true, loading: true, data: null, error: null })
    try {
      const res = await getArticleSummary(articleId)
      setSummaryModal({ show: true, loading: false, data: res.data, error: null })
    } catch (err) {
      setSummaryModal({
        show: true,
        loading: false,
        data: null,
        error: extractErrorMessage(err, 'Failed to load summary')
      })
    }
  }

  const followedTopics = Array.isArray(user?.followedTopics) ? user.followedTopics : []
  const topicOptions = Array.from(new Set([...SUGGESTED_TOPICS, ...followedTopics]))

  return (
    <div>
      <div className="mb-4">
        <h4 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
          <BsBookmarkStar className="text-primary" />
          <span>Bookmarks &amp; Personalization</span>
        </h4>
        <p className="text-muted mb-0 small">
          Saved stories and followed topics directly shape your personalized vector feed ranking.
        </p>
      </div>

      {/* Followed Topics Preferences */}
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-white">
          <h6 className="fw-bold mb-0">Followed Topics</h6>
        </div>
        <div className="card-body">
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

          <form className="d-flex gap-2" onSubmit={handleAddTopic} style={{ maxWidth: '400px' }}>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="Add custom topic..."
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm d-inline-flex align-items-center gap-1" disabled={savingTopics}>
              <BsPlusLg size={12} /> Add
            </button>
          </form>
        </div>
      </div>

      {/* Saved Bookmarks */}
      {loading ? (
        <LoadingSpinner message="Loading bookmarks..." />
      ) : bookmarks.length === 0 ? (
        <div className="card border-0 shadow-sm text-center py-5" data-testid="bookmarks-empty-state">
          <div className="card-body">
            <h5 className="fw-semibold text-dark mb-1">No bookmarks yet</h5>
            <p className="text-muted small mb-0">
              Bookmark articles from your Feed or Semantic Search to save them here and boost similar stories.
            </p>
          </div>
        </div>
      ) : (
        <div className="row g-3" data-testid="bookmarks-list">
          {bookmarks.map((b) => {
            const article = b.article || {}
            const aid = article._id || b.articleId

            return (
              <div key={b._id} className="col-12 col-lg-6">
                <div className="card border-0 shadow-sm h-100" data-testid="bookmark-card">
                  <div className="card-body d-flex flex-column">
                    <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                      <div className="d-flex flex-wrap gap-2 align-items-center">
                        <span className="badge bg-success-subtle text-success">{article.category || 'general'}</span>
                        {article.sourceName && (
                          <span className="badge bg-light text-dark border">{article.sourceName}</span>
                        )}
                      </div>
                      <small className="text-muted">{formatShortDate(article.publishedAt)}</small>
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
                      {truncateText(article.summary || article.cleanContent, 200)}
                    </p>

                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top">
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => handleOpenSummary(aid)}
                        >
                          <BsStars size={13} /> Summarize
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1"
                          onClick={() => handleRemoveBookmark(aid)}
                          data-testid="remove-bookmark-btn"
                        >
                          <BsTrash3 size={13} /> Remove
                        </button>
                      </div>

                      <a
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-link btn-sm text-decoration-none p-0 d-inline-flex align-items-center gap-1"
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

export default Bookmarks
