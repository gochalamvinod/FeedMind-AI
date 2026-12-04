import React, { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { BsBoxArrowUpRight, BsStars, BsCheckCircleFill, BsFileEarmarkText } from 'react-icons/bs'
import { formatDateTime, resolveArticleTarget } from '../../utils/helpers'

const ArticleSummaryModal = ({ show, onClose, loading, data, error }) => {
  useEffect(() => {
    if (!show) return undefined
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [show, onClose])

  if (!show) return null

  return (
    <div
      className="modal fade show d-block"
      tabIndex="-1"
      role="dialog"
      aria-modal="true"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', zIndex: 1060 }}
      data-testid="article-summary-modal"
    >
      <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable" role="document">
        <div className="modal-content shadow-lg border-0 rounded-4">
          <div className="modal-header border-bottom px-4 py-3">
            <h5 className="modal-title fw-bold text-dark d-flex align-items-center gap-2">
              <BsStars className="text-success" />
              <span>AI Article Summary</span>
            </h5>
            <button
              type="button"
              className="btn-close"
              aria-label="Close summary modal"
              onClick={onClose}
              data-testid="summary-modal-close-x"
            ></button>
          </div>

          <div className="modal-body px-4 py-4">
            {loading ? (
              <div className="d-flex flex-column align-items-center justify-content-center py-4">
                <div className="spinner-border text-primary" role="status">
                  <span className="visually-hidden">Generating summary...</span>
                </div>
                <p className="text-muted small mt-2 mb-0">Generating grounded summary...</p>
              </div>
            ) : error ? (
              <div className="alert alert-danger mb-0">{error}</div>
            ) : data ? (
              <div>
                <h6 className="fw-bold text-dark mb-2">{data.title}</h6>
                <div className="d-flex flex-wrap align-items-center gap-2 mb-3 text-muted small">
                  {data.sourceName && <span className="badge bg-light text-dark border">{data.sourceName}</span>}
                  {data.category && <span className="badge bg-success-subtle text-success">{data.category}</span>}
                  {data.publishedAt && <span>{formatDateTime(data.publishedAt)}</span>}
                  {data.cached && <span className="badge bg-secondary-subtle text-secondary">Cached</span>}
                </div>

                <div className="info-callout mb-3">
                  <div className="fw-semibold text-dark mb-1">Summary</div>
                  <p className="mb-0 text-dark" data-testid="summary-modal-text">
                    {data.summary}
                  </p>
                </div>

                {Array.isArray(data.keyPoints) && data.keyPoints.length > 0 && (
                  <div>
                    <div className="fw-semibold text-dark small text-uppercase mb-2">Key Takeaways</div>
                    <ul className="list-unstyled mb-0 d-flex flex-column gap-2" data-testid="summary-modal-keypoints">
                      {data.keyPoints.map((point, idx) => (
                        <li key={idx} className="d-flex align-items-start gap-2 small text-secondary">
                          <BsCheckCircleFill className="text-success mt-1 flex-shrink-0" />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <div className="modal-footer border-top px-4 py-3 d-flex justify-content-between">
            {data?.url ? (() => {
              const target = resolveArticleTarget(data)
              return target.isLocal ? (
                <Link
                  to={target.to}
                  onClick={onClose}
                  className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                >
                  <span>Open Document</span>
                  <BsFileEarmarkText size={12} />
                </Link>
              ) : (
                <a
                  href={target.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                >
                  <span>Open Original Article</span>
                  <BsBoxArrowUpRight size={12} />
                </a>
              )
            })() : (
              <span />
            )}

            <button
              type="button"
              className="btn btn-primary btn-sm px-4"
              onClick={onClose}
              data-testid="summary-modal-close-btn"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ArticleSummaryModal
