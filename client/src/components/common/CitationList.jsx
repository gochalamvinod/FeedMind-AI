import React from 'react'
import { Link } from 'react-router-dom'
import { BsBoxArrowUpRight, BsLink45Deg, BsFileEarmarkText } from 'react-icons/bs'
import { resolveArticleTarget } from '../../utils/helpers'

const CitationList = ({ citations = [] }) => {
  if (!Array.isArray(citations) || citations.length === 0) {
    return null
  }

  return (
    <div className="mt-3 pt-2 border-top" style={{ borderColor: '#f0f0f2' }} data-testid="citations-section">
      <div className="text-muted fw-semibold text-uppercase mb-2 d-flex align-items-center gap-1" style={{ fontSize: '0.7rem', letterSpacing: '0.05em' }}>
        <BsLink45Deg size={14} />
        <span>Sources ({citations.length})</span>
      </div>

      <div className="d-flex flex-column gap-2">
        {citations.map((c, idx) => {
          const badgeNum = c.citationNumber || idx + 1
          const target = resolveArticleTarget(c)

          return (
            <div
              key={`${c.url || c.title}-${idx}`}
              className="p-2 px-3 rounded-3 border"
              style={{ backgroundColor: '#fafafa', borderColor: '#e4e4e7' }}
              data-testid="citation-item"
            >
              <div className="d-flex align-items-center justify-content-between gap-2">
                {target.isLocal ? (
                  <Link
                    to={target.to}
                    className="fw-medium text-dark text-decoration-none d-inline-flex align-items-center gap-2 small min-w-0"
                    data-testid="citation-link"
                  >
                    <span
                      className="badge rounded-pill text-bg-dark flex-shrink-0"
                      style={{ fontSize: '0.68rem' }}
                    >
                      {badgeNum}
                    </span>
                    <span className="text-truncate">{c.title}</span>
                    <BsFileEarmarkText size={11} className="text-secondary flex-shrink-0" />
                  </Link>
                ) : (
                  <a
                    href={target.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fw-medium text-dark text-decoration-none d-inline-flex align-items-center gap-2 small min-w-0"
                    data-testid="citation-link"
                  >
                    <span
                      className="badge rounded-pill text-bg-dark flex-shrink-0"
                      style={{ fontSize: '0.68rem' }}
                    >
                      {badgeNum}
                    </span>
                    <span className="text-truncate">{c.title}</span>
                    <BsBoxArrowUpRight size={10} className="text-secondary flex-shrink-0" />
                  </a>
                )}
                {c.sourceName && (
                  <span className="text-muted flex-shrink-0" style={{ fontSize: '0.7rem' }}>
                    {c.sourceName}
                  </span>
                )}
              </div>

              {c.excerpt && (
                <p
                  className="text-muted mb-0 mt-1"
                  style={{ fontSize: '0.78rem', lineHeight: '1.4' }}
                >
                  &ldquo;{c.excerpt}&rdquo;
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default CitationList
