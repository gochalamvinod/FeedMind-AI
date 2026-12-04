import React, { useState, useEffect, useCallback } from 'react'
import { toast } from 'react-toastify'
import {
  BsShieldCheck,
  BsDatabase,
  BsHddStack,
  BsCpu,
  BsArrowRepeat,
  BsPlusLg,
  BsTrash3,
  BsCheckCircleFill,
  BsExclamationTriangleFill,
  BsCloudDownload
} from 'react-icons/bs'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts'
import {
  getAdminHealth,
  getFetchLogs,
  getEmbeddingFailures,
  retryEmbeddings,
  getAdminPolicies,
  createAdminPolicy,
  deleteAdminPolicy,
  createSource,
  updateSource,
  deleteSource,
  fetchSourceNow,
  extractErrorMessage
} from '../services/api'
import LoadingSpinner from '../components/common/LoadingSpinner'
import ConfirmModal from '../components/common/ConfirmModal'
import { formatDateTime } from '../utils/helpers'

const AdminConsole = () => {
  const [loading, setLoading] = useState(true)
  const [health, setHealth] = useState(null)
  const [logs, setLogs] = useState([])
  const [failures, setFailures] = useState({ failedArticles: [], failedChunks: [] })
  const [policies, setPolicies] = useState({ builtin: [], custom: [] })
  const [newPolicy, setNewPolicy] = useState({ name: '', description: '', blockedPatterns: '' })
  const [savingPolicy, setSavingPolicy] = useState(false)
  const [logStatusFilter, setLogStatusFilter] = useState('all')
  const [retrying, setRetrying] = useState(false)
  const [fetchingId, setFetchingId] = useState(null)

  const [newSource, setNewSource] = useState({
    name: '',
    url: '',
    type: 'rss',
    category: 'AI & Engineering',
    fetchIntervalMinutes: 60
  })
  const [creatingSource, setCreatingSource] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)

  const loadAdminData = useCallback(async () => {
    try {
      const [hRes, lRes, fRes, pRes] = await Promise.all([
        getAdminHealth(),
        getFetchLogs({ limit: 50 }),
        getEmbeddingFailures(),
        getAdminPolicies().catch(() => ({ data: { builtin: [], custom: [] } }))
      ])
      setHealth(hRes.data || null)
      setLogs(lRes.data?.logs || [])
      setFailures(fRes.data || { failedArticles: [], failedChunks: [] })
      setPolicies(pRes.data || { builtin: [], custom: [] })
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load admin console'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAdminData()
  }, [loadAdminData])

  const handleCreateSource = async (e) => {
    e.preventDefault()
    if (!newSource.name.trim() || !newSource.url.trim()) {
      toast.error('Source name and URL are required')
      return
    }
    try {
      setCreatingSource(true)
      await createSource({
        ...newSource,
        name: newSource.name.trim(),
        url: newSource.url.trim()
      })
      toast.success('Source added')
      setNewSource({
        name: '',
        url: '',
        type: 'rss',
        category: 'AI & Engineering',
        fetchIntervalMinutes: 60
      })
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to add source'))
    } finally {
      setCreatingSource(false)
    }
  }

  const handleToggleActive = async (source) => {
    try {
      await updateSource(source._id, { active: !source.active })
      toast.info(`${source.name} ${source.active ? 'paused' : 'activated'}`)
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to update source'))
    }
  }

  const handleFetchNow = async (source) => {
    try {
      setFetchingId(source._id)
      const res = await fetchSourceNow(source._id)
      const stats = res.data?.stats || {}
      if (res.data?.error) {
        toast.warning(`Fetch error logged for ${source.name}: ${res.data.error}`)
      } else {
        toast.success(
          `Synced ${source.name}: ${stats.created ?? 0} new, ${stats.updated ?? 0} updated, ${stats.skipped ?? 0} skipped`
        )
      }
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Source fetch failed'))
    } finally {
      setFetchingId(null)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    try {
      await deleteSource(deleteTarget._id)
      toast.success(`Deleted ${deleteTarget.name}`)
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to delete source'))
    }
  }

  const handleRetryEmbeddings = async () => {
    try {
      setRetrying(true)
      const res = await retryEmbeddings()
      toast.success(
        `Retried ${res.data?.retried ?? 0}: ${res.data?.succeeded ?? 0} succeeded, ${res.data?.failed ?? 0} failed`
      )
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Retry embeddings failed'))
    } finally {
      setRetrying(false)
    }
  }

  const handleCreatePolicy = async (e) => {
    e.preventDefault()
    if (!newPolicy.name.trim()) {
      toast.error('Policy name is required')
      return
    }
    try {
      setSavingPolicy(true)
      await createAdminPolicy(newPolicy)
      toast.success('Custom AI policy saved')
      setNewPolicy({ name: '', description: '', blockedPatterns: '' })
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to create policy'))
    } finally {
      setSavingPolicy(false)
    }
  }

  const handleDeletePolicy = async (id) => {
    try {
      await deleteAdminPolicy(id)
      toast.info('Policy rule removed')
      await loadAdminData()
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to delete policy'))
    }
  }

  if (loading) {
    return <LoadingSpinner fullPage message="Loading admin telemetry..." />
  }

  const mongo = health?.services?.mongodb || {}
  const chroma = health?.services?.chroma || {}
  const ai = health?.services?.ai || {}
  const sourcesSummary = health?.sources || {}
  const sources = sourcesSummary.details || []
  const collections = mongo.collections || {}

  const chartData = Object.entries(collections).map(([name, count]) => ({
    name,
    count
  }))

  const filteredLogs = logs.filter((l) =>
    logStatusFilter === 'all' ? true : l.status === logStatusFilter
  )

  return (
    <div>
      {/* Header */}
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-4">
        <div>
          <h4 className="fw-bold text-dark mb-1 d-flex align-items-center gap-2">
            <BsShieldCheck className="text-primary" />
            <span>Admin Operations Console</span>
          </h4>
          <p className="text-muted mb-0 small">
            MongoDB &amp; ChromaDB health, RSS/API source management, ingestion logs, and embedding failures
          </p>
        </div>

        <button
          type="button"
          className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
          onClick={loadAdminData}
          data-testid="admin-refresh-btn"
        >
          <BsArrowRepeat size={14} /> Refresh
        </button>
      </div>

      {/* Infrastructure Health Cards */}
      <div className="row g-3 mb-4">
        <div className="col-6 col-lg-3">
          <div className="stat-card h-100" data-testid="health-mongodb-card">
            <div>
              <div className="stat-label">MongoDB</div>
              <div className="stat-value fs-5">
                {mongo.ok ? (
                  <span className="text-success d-inline-flex align-items-center gap-1">
                    <BsCheckCircleFill size={16} /> Connected
                  </span>
                ) : (
                  <span className="text-danger d-inline-flex align-items-center gap-1">
                    <BsExclamationTriangleFill size={16} /> Offline
                  </span>
                )}
              </div>
              <small className="text-muted">{collections.articles ?? 0} articles</small>
            </div>
            <div className="stat-icon-wrapper bg-success-subtle text-success">
              <BsDatabase />
            </div>
          </div>
        </div>

        <div className="col-6 col-lg-3">
          <div className="stat-card h-100" data-testid="health-chroma-card">
            <div>
              <div className="stat-label">ChromaDB</div>
              <div className="stat-value fs-5">
                {chroma.ok ? (
                  <span className="text-success d-inline-flex align-items-center gap-1">
                    <BsCheckCircleFill size={16} /> Online
                  </span>
                ) : (
                  <span className="text-warning d-inline-flex align-items-center gap-1">
                    <BsExclamationTriangleFill size={16} /> Unavailable
                  </span>
                )}
              </div>
              <small className="text-muted">{chroma.vectorCount ?? 0} vectors</small>
            </div>
            <div className="stat-icon-wrapper bg-primary-subtle text-primary">
              <BsHddStack />
            </div>
          </div>
        </div>

        <div className="col-6 col-lg-3">
          <div className="stat-card h-100" data-testid="health-ai-card">
            <div>
              <div className="stat-label">AI Engine</div>
              <div className="stat-value fs-5 text-capitalize">{ai.mode || 'deterministic'}</div>
              <small className="text-muted">{ai.embeddingModel || 'gemini-embedding-2'} (768d)</small>
            </div>
            <div className="stat-icon-wrapper bg-info-subtle text-info">
              <BsCpu />
            </div>
          </div>
        </div>

        <div className="col-6 col-lg-3">
          <div className="stat-card h-100" data-testid="health-sources-card">
            <div>
              <div className="stat-label">Source Health</div>
              <div className="stat-value fs-5">
                {sourcesSummary.healthy ?? 0} / {sourcesSummary.total ?? 0}
              </div>
              <small className="text-danger">
                {sourcesSummary.failing ?? 0} failing
              </small>
            </div>
            <div className="stat-icon-wrapper bg-warning-subtle text-warning">
              <BsCloudDownload />
            </div>
          </div>
        </div>
      </div>

      {/* Add Source + Collection Metrics */}
      <div className="row g-4 mb-4">
        <div className="col-lg-6">
          <div className="card border-0 shadow-sm h-100 mb-0">
            <div className="card-header bg-white">
              <h6 className="fw-bold mb-0">Add Content Source (RSS / Public API)</h6>
            </div>
            <div className="card-body">
              <form onSubmit={handleCreateSource} className="row g-2">
                <div className="col-md-6">
                  <label className="form-label small fw-semibold text-secondary">Name</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    placeholder="MIT Tech Review"
                    value={newSource.name}
                    onChange={(e) => setNewSource((p) => ({ ...p, name: e.target.value }))}
                    data-testid="source-name-input"
                  />
                </div>
                <div className="col-md-3">
                  <label className="form-label small fw-semibold text-secondary">Type</label>
                  <select
                    className="form-select form-select-sm"
                    value={newSource.type}
                    onChange={(e) => setNewSource((p) => ({ ...p, type: e.target.value }))}
                    data-testid="source-type-select"
                  >
                    <option value="rss">RSS</option>
                    <option value="api">JSON API</option>
                  </select>
                </div>
                <div className="col-md-3">
                  <label className="form-label small fw-semibold text-secondary">Category</label>
                  <input
                    type="text"
                    className="form-control form-control-sm"
                    value={newSource.category}
                    onChange={(e) => setNewSource((p) => ({ ...p, category: e.target.value }))}
                    data-testid="source-category-input"
                  />
                </div>
                <div className="col-md-9">
                  <label className="form-label small fw-semibold text-secondary">Feed / API URL</label>
                  <input
                    type="url"
                    className="form-control form-control-sm"
                    placeholder="https://example.com/rss.xml"
                    value={newSource.url}
                    onChange={(e) => setNewSource((p) => ({ ...p, url: e.target.value }))}
                    data-testid="source-url-input"
                  />
                </div>
                <div className="col-md-3 d-grid align-items-end">
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm mt-auto d-inline-flex align-items-center justify-content-center gap-1"
                    disabled={creatingSource}
                    data-testid="source-create-btn"
                  >
                    <BsPlusLg size={12} /> Add Source
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        <div className="col-lg-6">
          <div className="card border-0 shadow-sm h-100 mb-0">
            <div className="card-header bg-white">
              <h6 className="fw-bold mb-0">MongoDB Collection Metrics</h6>
            </div>
            <div className="card-body" style={{ height: '210px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#123c35" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Sources Management Table */}
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-header bg-white d-flex justify-content-between align-items-center">
          <h6 className="fw-bold mb-0">Managed Sources ({sources.length})</h6>
        </div>
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="custom-table" data-testid="admin-sources-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Category</th>
                  <th>Health</th>
                  <th>Last Fetched</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sources.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center text-muted py-4">
                      No sources configured yet. Add an RSS feed or JSON API above.
                    </td>
                  </tr>
                ) : (
                  sources.map((src) => (
                    <tr key={src._id} data-testid="admin-source-row">
                      <td>
                        <div className="fw-semibold text-dark">{src.name}</div>
                        <small className="text-muted text-break">{src.url}</small>
                      </td>
                      <td>
                        <span className="badge bg-light text-dark border text-uppercase">{src.type}</span>
                      </td>
                      <td>{src.category}</td>
                      <td>
                        {src.lastStatus === 'ok' ? (
                          <span className="badge bg-success-subtle text-success">Healthy</span>
                        ) : src.lastStatus === 'error' ? (
                          <div>
                            <span className="badge bg-danger-subtle text-danger">
                              Error ({src.consecutiveFailures})
                            </span>
                            {src.lastError && (
                              <small className="d-block text-danger mt-1">{src.lastError}</small>
                            )}
                          </div>
                        ) : (
                          <span className="badge bg-secondary-subtle text-secondary">Never Fetched</span>
                        )}
                      </td>
                      <td className="small text-muted">{formatDateTime(src.lastFetchedAt)}</td>
                      <td className="text-end">
                        <div className="d-inline-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-outline-primary btn-sm"
                            onClick={() => handleFetchNow(src)}
                            disabled={fetchingId === src._id}
                            data-testid="source-fetch-btn"
                          >
                            {fetchingId === src._id ? 'Fetching...' : 'Fetch Now'}
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${src.active ? 'btn-outline-secondary' : 'btn-outline-success'}`}
                            onClick={() => handleToggleActive(src)}
                          >
                            {src.active ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            onClick={() => setDeleteTarget(src)}
                            data-testid="source-delete-btn"
                          >
                            <BsTrash3 />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Embedding Failures & Retry */}
      <div className="card border-0 shadow-sm mb-4" data-testid="admin-embedding-failures-card">
        <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
          <h6 className="fw-bold mb-0">
            Embedding Failures (Articles: {failures.failedArticles?.length ?? 0}, Chunks: {failures.failedChunks?.length ?? 0})
          </h6>
          <button
            type="button"
            className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
            onClick={handleRetryEmbeddings}
            disabled={retrying}
            data-testid="retry-embeddings-btn"
          >
            <BsArrowRepeat size={14} /> {retrying ? 'Retrying...' : 'Retry Failed Embeddings'}
          </button>
        </div>
        <div className="card-body">
          {failures.failedArticles?.length === 0 && failures.failedChunks?.length === 0 ? (
            <div className="text-success small d-flex align-items-center gap-2">
              <BsCheckCircleFill /> All indexed articles and chunks are embedded cleanly in ChromaDB.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="custom-table">
                <thead>
                  <tr>
                    <th>Article</th>
                    <th>Category</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {(failures.failedArticles || []).map((a) => (
                    <tr key={a._id}>
                      <td className="fw-medium">{a.title}</td>
                      <td>{a.category}</td>
                      <td className="text-danger small">{a.embeddingError || 'Unknown error'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* My AI Security Policies */}
      <div className="card border-0 shadow-sm mb-4" data-testid="admin-policies-card">
        <div className="card-header bg-white">
          <h6 className="fw-bold mb-0">My AI Security &amp; Policy Rules</h6>
        </div>
        <div className="card-body">
          <div className="row g-3 mb-3">
            {(policies.builtin || []).map((p) => (
              <div key={p.id} className="col-md-4">
                <div className="p-2 px-3 border rounded bg-light h-100">
                  <div className="fw-semibold small text-dark">{p.name}</div>
                  <small className="text-muted">{p.description}</small>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreatePolicy} className="row g-2 align-items-end mb-3">
            <div className="col-md-3">
              <label className="form-label small fw-semibold text-secondary">Custom Policy Name</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Confidential HR Policy"
                value={newPolicy.name}
                onChange={(e) => setNewPolicy((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small fw-semibold text-secondary">Description</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="Block salary or HR compensation queries"
                value={newPolicy.description}
                onChange={(e) => setNewPolicy((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
            <div className="col-md-3">
              <label className="form-label small fw-semibold text-secondary">Blocked Keywords (comma-separated)</label>
              <input
                type="text"
                className="form-control form-control-sm"
                placeholder="salary, payroll, ssn"
                value={newPolicy.blockedPatterns}
                onChange={(e) => setNewPolicy((p) => ({ ...p, blockedPatterns: e.target.value }))}
              />
            </div>
            <div className="col-md-2 d-grid">
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingPolicy}>
                <BsPlusLg size={12} /> Add Policy
              </button>
            </div>
          </form>

          {(policies.custom || []).length > 0 && (
            <div className="d-flex flex-wrap gap-2">
              {policies.custom.map((rule) => (
                <span key={rule._id} className="badge bg-primary-subtle text-primary border border-primary-subtle py-2 px-3 d-inline-flex align-items-center gap-2">
                  <span>
                    <strong>{rule.name}</strong>
                    {rule.blockedPatterns?.length ? `: ${rule.blockedPatterns.join(', ')}` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn-close btn-close-sm"
                    style={{ fontSize: '0.6rem' }}
                    aria-label="Delete policy"
                    onClick={() => handleDeletePolicy(rule._id)}
                  />
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Fetch Logs */}
      <div className="card border-0 shadow-sm">
        <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
          <h6 className="fw-bold mb-0">Ingestion Fetch Logs ({filteredLogs.length})</h6>
          <div className="d-flex gap-2">
            {['all', 'success', 'error'].map((status) => (
              <button
                type="button"
                key={status}
                className={`topic-pill text-capitalize ${logStatusFilter === status ? 'active' : ''}`}
                onClick={() => setLogStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body p-0">
          <div className="table-responsive">
            <table className="custom-table" data-testid="admin-fetch-logs-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Status</th>
                  <th>Fetched</th>
                  <th>New / Updated / Skipped</th>
                  <th>Duration</th>
                  <th>Error Details</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center text-muted py-4">
                      No fetch logs recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log._id} data-testid="admin-fetch-log-row">
                      <td className="fw-medium">{log.sourceName}</td>
                      <td>
                        <span
                          className={`badge ${
                            log.status === 'success'
                              ? 'bg-success-subtle text-success'
                              : 'bg-danger-subtle text-danger'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td>{log.itemsFetched}</td>
                      <td className="small">
                        +{log.itemsCreated} / ~{log.itemsUpdated} / ={log.itemsSkipped}
                      </td>
                      <td className="small text-muted">{log.durationMs} ms</td>
                      <td className="small text-danger">{log.errorMessage || '—'}</td>
                      <td className="small text-muted">{formatDateTime(log.createdAt)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ConfirmModal
        show={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title="Delete Source"
        message={`Delete "${deleteTarget?.name || ''}" and all its indexed articles and ChromaDB chunks?`}
        confirmText="Delete Source"
      />
    </div>
  )
}

export default AdminConsole
