import React, { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { BsArrowLeft, BsFileEarmarkText } from 'react-icons/bs'
import { getArticle, extractErrorMessage } from '../services/api'
import LoadingSpinner from '../components/common/LoadingSpinner'

const DocViewer = () => {
  const { id } = useParams()
  const [article, setArticle] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const loadDoc = async () => {
      try {
        setLoading(true)
        const res = await getArticle(id)
        if (active) {
          setArticle(res.data?.article || null)
        }
      } catch (err) {
        if (active) {
          setError(extractErrorMessage(err, 'Failed to load document'))
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    loadDoc()
    return () => {
      active = false
    }
  }, [id])

  if (loading) {
    return (
      <div className="py-5 text-center">
        <LoadingSpinner message="Loading document..." />
      </div>
    )
  }

  if (error || !article) {
    return (
      <div className="container py-5" style={{ maxWidth: '780px' }}>
        <Link to="/" className="btn btn-light border btn-sm rounded-pill mb-3 d-inline-flex align-items-center gap-1">
          <BsArrowLeft size={13} /> Back to Chat
        </Link>
        <div className="alert alert-danger rounded-3">{error || 'Document not found'}</div>
      </div>
    )
  }

  return (
    <div className="container py-4" style={{ maxWidth: '820px' }} data-testid="doc-viewer-page">
      <div className="d-flex justify-content-between align-items-center mb-3">
        <Link to="/" className="btn btn-light border btn-sm rounded-pill d-inline-flex align-items-center gap-1">
          <BsArrowLeft size={13} /> Back to Chat
        </Link>
        <span className="badge bg-light text-secondary border text-capitalize">
          {article.originType || 'document'}
        </span>
      </div>

      <div className="card border rounded-4 shadow-sm">
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-2 mb-2">
            <BsFileEarmarkText className="text-dark flex-shrink-0" size={18} />
            <h5 className="fw-semibold mb-0 text-dark">{article.fileName || article.title}</h5>
          </div>
          <p className="text-muted small mb-3">
            {article.sourceName}
          </p>
          <pre
            className="p-3 rounded-3 bg-light border mb-0 small text-dark"
            style={{ whiteSpace: 'pre-wrap', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
          >
            {article.cleanContent || article.rawContent}
          </pre>
        </div>
      </div>
    </div>
  )
}

export default DocViewer
