import React, { useState, useEffect, useCallback } from 'react'
import { toast } from 'react-toastify'
import {
  BsJournalText,
  BsArrowRepeat,
  BsBoxArrowUpRight,
  BsStars
} from 'react-icons/bs'
import { getDigest, getArticleSummary, extractErrorMessage } from '../services/api'
import LoadingSpinner from '../components/common/LoadingSpinner'
import ArticleSummaryModal from '../components/common/ArticleSummaryModal'

const Digest = () => {
  const todayStr = new Date().toISOString().slice(0, 10)
  const [date, setDate] = useState(todayStr)
  const [topic, setTopic] = useState('All')
  const [loading, setLoading] = useState(true)
  const [digests, setDigests] = useState([])
  const [topicsList, setTopicsList] = useState(['All'])

  const [summaryModal, setSummaryModal] = useState({
    show: false,
    loading: false,
    data: null,
    error: null
  })

  const fetchDigest = useCallback(async ({ targetDate = date, targetTopic = topic, refresh = false } = {}) => {
    try {
      setLoading(true)
      const params = { date: targetDate }
      if (targetTopic && targetTopic !== 'All') {
        params.topic = targetTopic
      }
      if (refresh) {
        params.refresh = 'true'
      }

      const res = await getDigest(params)
      const list = res.data?.digests || []
      setDigests(list)

      if (targetTopic === 'All' && list.length > 0) {
        setTopicsList(['All', ...list.map((d) => d.topic)])
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load daily topic digest'))
    } finally {
      setLoading(false)
    }
  }, [date, topic])

  useEffect(() => {
    fetchDigest({ targetDate: date, targetTopic: topic, refresh: false })
  }, [date, topic, fetchDigest])

  const handleOpenSummary = async (articleId) => {
    if (!articleId) return
    setSummaryModal({ show: true, loading: true, data: null, error: null })
    try {
      const res = await getArticleSummary(articleId)
      setSummaryModal({ show: true, loading: false, data: res.data, error: null })
    } catch (err) {
      setSummaryModal({
        show: true,
        loading: false,
        data: null,
        error: extractErrorMessage(err, 'Failed to load article summary')
      })
    }
  }

  return (
    <div>
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
        <div>
          <h4 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
            <BsJournalText className="text-primary" />
            <span>Daily Topic Digests</span>
          </h4>
          <p className="text-muted mb-0 small">
            Automated topic briefings synthesized from collected stories with source highlights.
          </p>
        </div>

        <div className="d-flex flex-wrap align-items-center gap-2">
          <input
            type="date"
            className="form-control form-control-sm"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            style={{ width: '160px' }}
            data-testid="digest-date-input"
          />
          <button
            type="button"
            className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
            onClick={() => fetchDigest({ targetDate: date, targetTopic: topic, refresh: true })}
            disabled={loading}
            data-testid="digest-refresh-btn"
          >
            <BsArrowRepeat size={14} /> Regenerate
          </button>
        </div>
      </div>

      {/* Topic Pills */}
      <div className="d-flex flex-wrap gap-2 mb-4" data-testid="digest-topic-filters">
        {topicsList.map((t) => (
          <button
            type="button"
            key={t}
            className={`topic-pill ${topic === t ? 'active' : ''}`}
            onClick={() => setTopic(t)}
          >
            {t}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSpinner message="Generating daily topic digests..." />
      ) : digests.length === 0 ? (
        <div className="card border-0 shadow-sm text-center py-5" data-testid="digest-empty-state">
          <div className="card-body">
            <h5 className="fw-semibold text-dark mb-1">No digest available for {date}</h5>
            <p className="text-muted small mb-0">
              Ingest articles from sources first, then click Regenerate.
            </p>
          </div>
        </div>
      ) : (
        <div className="row g-4" data-testid="digest-list">
          {digests.map((digest) => (
            <div key={`${digest.date}-${digest.topic}`} className="col-12 col-lg-6">
              <div className="card border-0 shadow-sm h-100" data-testid="digest-card">
                <div className="card-header bg-white d-flex justify-content-between align-items-center">
                  <div>
                    <h6 className="fw-bold text-primary mb-0">{digest.topic}</h6>
                    <small className="text-muted">{digest.date}</small>
                  </div>
                  <span className="badge bg-success-subtle text-success border border-success-subtle text-capitalize">
                    {digest.generatedBy || 'deterministic'}
                  </span>
                </div>

                <div className="card-body d-flex flex-column">
                  <div className="info-callout mb-3">
                    <p className="mb-0 text-dark small lh-base">{digest.summary}</p>
                  </div>

                  {Array.isArray(digest.highlights) && digest.highlights.length > 0 && (
                    <div>
                      <div className="small fw-semibold text-muted text-uppercase mb-2">
                        Highlighted Stories ({digest.highlights.length})
                      </div>
                      <div className="d-flex flex-column gap-2">
                        {digest.highlights.map((item, idx) => (
                          <div key={idx} className="p-2 px-3 rounded border bg-light">
                            <div className="d-flex justify-content-between align-items-start gap-2">
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="fw-semibold text-dark text-decoration-none small d-inline-flex align-items-center gap-1"
                              >
                                <span>{item.title}</span>
                                <BsBoxArrowUpRight size={11} className="text-primary flex-shrink-0" />
                              </a>

                              {item.articleId && (
                                <button
                                  type="button"
                                  className="btn btn-link btn-sm p-0 text-decoration-none text-primary d-inline-flex align-items-center gap-1 flex-shrink-0"
                                  onClick={() => handleOpenSummary(item.articleId)}
                                >
                                  <BsStars size={12} /> Summary
                                </button>
                              )}
                            </div>
                            {item.takeaway && (
                              <p className="text-secondary small mb-0 mt-1">{item.takeaway}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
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

export default Digest
