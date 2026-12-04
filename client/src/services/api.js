import axios from 'axios'

/**
 * Normalize VITE_API_URL so both full URLs and Render schemeless hostnames
 * (`fromService.property: host`) resolve cleanly to `<origin>/api`.
 * @param {string} [rawUrl]
 * @returns {string}
 */
export const resolveBaseUrl = (rawUrl = import.meta.env.VITE_API_URL) => {
  if (!rawUrl || !String(rawUrl).trim()) {
    return '/api'
  }
  let normalized = String(rawUrl).trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`
  }
  if (!normalized.toLowerCase().endsWith('/api')) {
    normalized = `${normalized}/api`
  }
  return normalized
}

/**
 * Extract backend error message consistently across `{ error }`, `{ message }`, and Axios errors.
 * @param {any} err
 * @param {string} [fallback]
 * @returns {string}
 */
export const extractErrorMessage = (err, fallback = 'Request failed') => {
  return (
    err?.response?.data?.error ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  )
}

const api = axios.create({
  baseURL: resolveBaseUrl(),
  headers: {
    'Content-Type': 'application/json'
  }
})

// Attach JWT bearer token on every outgoing request
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token')
    if (token) {
      config.headers = config.headers || {}
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// Auto-logout and redirect to /login on HTTP 401 outside auth pages and initial /auth/me probe
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl = String(error?.config?.url || '')
    const isAuthProbe = reqUrl.includes('/auth/me') || reqUrl.includes('/auth/login') || reqUrl.includes('/auth/register')
    if (error.response && error.response.status === 401 && !isAuthProbe) {
      localStorage.removeItem('token')
      localStorage.removeItem('user')
      if (
        typeof window !== 'undefined' &&
        window.location.pathname !== '/login' &&
        window.location.pathname !== '/register'
      ) {
        window.location.href = '/login'
      }
    }
    return Promise.reject(error)
  }
)

// Auth & User Preferences
export const loginUser = (credentials) => api.post('/auth/login', credentials)
export const registerUser = (payload) => api.post('/auth/register', payload)
export const getMe = () => api.get('/auth/me')
export const updatePreferences = (followedTopics) =>
  api.put('/auth/preferences', { followedTopics })

// Personalized Feed & Bookmarks
export const getFeed = (params = {}) => api.get('/feed', { params })
export const getBookmarks = () => api.get('/bookmarks')
export const addBookmark = (articleId) => api.post('/bookmarks', { articleId })
export const removeBookmark = (articleId) => api.delete(`/bookmarks/${articleId}`)

// Semantic Search, Ask AI, Chats, Ingestion, Summaries & Digest
export const searchArticles = (params = {}) => api.get('/search', { params })
export const askAI = (payload) => api.post('/ask', payload)
export const refinePromptApi = (payload) => api.post('/ask/refine-prompt', payload)
export const getChats = () => api.get('/chats')
export const createChat = (payload = {}) => api.post('/chats', payload)
export const getChat = (id) => api.get(`/chats/${id}`)
export const deleteChat = (id) => api.delete(`/chats/${id}`)
export const ingestUrl = (payload) => api.post('/ingest/url', payload)
export const ingestText = (payload) => api.post('/ingest/text', payload)
export const ingestDocuments = (formData) =>
  api.post('/ingest/document', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
export const getMyUploads = (params = {}) => api.get('/ingest/uploads', { params })
export const deleteUpload = (id) => api.delete(`/ingest/uploads/${id}`)
export const getArticle = (id) => api.get(`/articles/${id}`)
export const getArticleSummary = (id) => api.get(`/articles/${id}/summary`)
export const getDigest = (params = {}) => api.get('/digest', { params })

// Sources
export const getSources = () => api.get('/sources')
export const createSource = (payload) => api.post('/sources', payload)
export const updateSource = (id, payload) => api.put(`/sources/${id}`, payload)
export const deleteSource = (id) => api.delete(`/sources/${id}`)
export const fetchSourceNow = (id) => api.post(`/sources/${id}/fetch`)

// Admin Operations
export const getAdminHealth = () => api.get('/admin/health')
export const getFetchLogs = (params = {}) => api.get('/admin/fetch-logs', { params })
export const getEmbeddingFailures = () => api.get('/admin/embedding-failures')
export const retryEmbeddings = () => api.post('/admin/retry-embeddings')
export const getAdminPolicies = () => api.get('/admin/policies')
export const createAdminPolicy = (payload) => api.post('/admin/policies', payload)
export const deleteAdminPolicy = (id) => api.delete(`/admin/policies/${id}`)

export default api
