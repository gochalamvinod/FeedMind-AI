import React, { useState, useEffect, useRef, useCallback } from 'react'
import { toast } from 'react-toastify'
import {
  BsArrowUp,
  BsLink45Deg,
  BsPaperclip,
  BsTrash3,
  BsShieldLockFill,
  BsStars,
  BsFileEarmarkText
} from 'react-icons/bs'
import {
  askAI,
  refinePromptApi,
  ingestUrl,
  ingestText,
  ingestDocuments,
  deleteUpload,
  extractErrorMessage
} from '../services/api'
import { useChat } from '../context/ChatContext'
import LoadingSpinner from '../components/common/LoadingSpinner'
import CitationList from '../components/common/CitationList'

const FORBIDDEN_ARCHIVES = ['.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.cab', '.iso']

const STARTER_PROMPTS = [
  'Summarize the attached files and links',
  'What are the key takeaways and facts?',
  'Check what security policies apply to this chat'
]

function countWords(str) {
  return String(str || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length
}

const FAST_GREETING_RX =
  /^(?:hi+|hello+|hey+|yo+|hola|good\s+(?:morning|afternoon|evening)|how\s+are\s+you(?:\s+doing)?(?:\s+today)?|thanks?(?:\s+you)?(?:\s+so\s+much|\s+a\s+lot)?|bye|ok(?:ay)?)[!.?\s]*$/i

const AskAI = () => {
  const {
    activeChatId,
    messages,
    loadingMessages,
    uploads,
    uploadStats,
    showUploadsDrawer,
    setActiveChatId,
    setActiveChatTitle,
    setMessages,
    setShowUploadsDrawer,
    loadChatsList,
    refreshUploads
  } = useChat()

  const [question, setQuestion] = useState('')
  const [sending, setSending] = useState(false)
  const [refiningPrompt, setRefiningPrompt] = useState(false)
  const [pendingRefinement, setPendingRefinement] = useState(null)

  const [showUrlBar, setShowUrlBar] = useState(false)
  const [urlInput, setUrlInput] = useState('')
  const [ingestingUrl, setIngestingUrl] = useState(false)
  const [uploadingDocs, setUploadingDocs] = useState(false)

  const fileInputRef = useRef(null)
  const textareaRef = useRef(null)
  const messagesEndRef = useRef(null)
  const inFlightRef = useRef(false)
  const activeChatIdRef = useRef(activeChatId)

  useEffect(() => {
    activeChatIdRef.current = activeChatId
  }, [activeChatId])

  const scrollToBottom = useCallback(() => {
    if (messagesEndRef.current && typeof messagesEndRef.current.scrollIntoView === 'function') {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, sending, scrollToBottom])

  useEffect(() => {
    setPendingRefinement(null)
  }, [activeChatId])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [question])

  const handleComposerPaste = async (e) => {
    const pasted = e.clipboardData?.getData('text') || ''
    const wc = countWords(pasted)
    if (wc <= 100) {
      return
    }

    e.preventDefault()
    const requestChatId = activeChatId
    try {
      setUploadingDocs(true)
      const res = await ingestText({
        text: pasted,
        chatId: requestChatId || undefined,
        createChat: !requestChatId,
        category: 'Documents'
      })
      const data = res.data || {}
      const resolvedChatId = data.chatId || requestChatId
      const stillOnSameChat = activeChatIdRef.current === requestChatId
      if (stillOnSameChat) {
        if (data.chatId && data.chatId !== requestChatId) {
          setActiveChatId(data.chatId)
        }
        if (data.chatTitle) {
          setActiveChatTitle(data.chatTitle)
        }
        const note = `Saved pasted text (${data.wordCount} words) as "${data.fileName}"`
        toast.success(note)
        setMessages((prev) => [
          ...prev,
          {
            _id: `sys-${Date.now()}`,
            role: 'system',
            content: note,
            createdAt: new Date().toISOString()
          }
        ])
        if (resolvedChatId === requestChatId) {
          refreshUploads(resolvedChatId)
        }
      }
      loadChatsList(false)
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to save pasted text'))
    } finally {
      setUploadingDocs(false)
    }
  }

  const executeSend = async (finalText, { skipRefine = true, acceptedFrom = null, corrections = [] } = {}) => {
    const clean = String(finalText || '').trim()
    if (!clean || inFlightRef.current) return

    inFlightRef.current = true
    const requestChatId = activeChatId
    const wc = countWords(clean)
    const isLongPaste = wc > 100
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

    setPendingRefinement(null)
    if (!isLongPaste) {
      setMessages((prev) => [
        ...prev,
        {
          _id: tempId,
          role: 'user',
          content: clean,
          createdAt: new Date().toISOString()
        }
      ])
    }
    setQuestion('')

    try {
      setSending(true)
      const payload = {
        question: clean,
        topK: 5,
        scope: 'auto',
        skipRefine,
        ...(acceptedFrom
          ? {
              promptModified: true,
              normalizedQuestion: clean,
              typoCorrections: corrections
            }
          : {}),
        ...(requestChatId ? { chatId: requestChatId } : { createChat: true })
      }

      const res = await askAI(payload)
      const data = res.data || {}
      const resolvedChatId = data.chatId || requestChatId
      const stillOnSameChat = activeChatIdRef.current === requestChatId

      if (stillOnSameChat) {
        if (data.chatId && data.chatId !== requestChatId) {
          setActiveChatId(data.chatId)
        }
        if (data.chatTitle) {
          setActiveChatTitle(data.chatTitle)
        }

        if (data.convertedToTxt) {
          toast.success(`Saved long text as "${data.fileName}"`)
          setMessages((prev) => [
            ...prev,
            {
              _id: `sys-${Date.now()}`,
              role: 'system',
              content: `Saved long text (${data.wordCount} words) as "${data.fileName}"`,
              createdAt: new Date().toISOString()
            }
          ])
          if (resolvedChatId === requestChatId) {
            refreshUploads(resolvedChatId)
          }
        } else {
          const appliedCorrections =
            Array.isArray(data.typoCorrections) && data.typoCorrections.length > 0
              ? data.typoCorrections
              : corrections
          const wasRefined = Boolean(data.promptModified || acceptedFrom)
          setMessages((prev) => [
            ...prev,
            {
              _id: `ans-${Date.now()}`,
              role: 'assistant',
              content: data.answer,
              refused: Boolean(data.refused),
              policyViolation: Boolean(data.policyViolation),
              violatedPolicy: data.violatedPolicy || null,
              refusalReason: data.refusalReason || null,
              citations: data.citations || [],
              retrievedCount: data.retrievedCount ?? 0,
              tokenStats: data.tokenStats || null,
              normalizedQuestion: wasRefined ? data.normalizedQuestion || clean : null,
              promptModified: wasRefined,
              typoCorrections: appliedCorrections,
              createdAt: new Date().toISOString()
            }
          ])
        }
      }

      loadChatsList(false)
    } catch (err) {
      if (!isLongPaste && activeChatIdRef.current === requestChatId) {
        setMessages((prev) => prev.filter((m) => m._id !== tempId))
        setQuestion(clean)
      }
      toast.error(extractErrorMessage(err, 'Failed to get response'))
    } finally {
      inFlightRef.current = false
      setSending(false)
    }
  }

  const submitQuestion = async (qText = question) => {
    const clean = String(qText || '').trim()
    if (!clean || inFlightRef.current) {
      return
    }

    if (countWords(clean) > 100 || FAST_GREETING_RX.test(clean)) {
      await executeSend(clean, { skipRefine: true })
      return
    }

    inFlightRef.current = true
    let showRefinementPreview = false
    try {
      setRefiningPrompt(true)
      const res = await refinePromptApi({ prompt: clean })
      const data = res.data || {}
      if (data.promptModified && data.normalized && data.normalized !== clean) {
        setPendingRefinement({
          original: clean,
          normalized: data.normalized,
          corrections: data.corrections || [],
          refiner: data.refiner || 'gemini'
        })
        showRefinementPreview = true
      }
    } catch {
      // Non-blocking fallback
    } finally {
      inFlightRef.current = false
      setRefiningPrompt(false)
    }

    if (!showRefinementPreview) {
      await executeSend(clean, { skipRefine: true })
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!question.trim()) return
    submitQuestion(question)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (question.trim() && !sending && !uploadingDocs && !refiningPrompt) {
        submitQuestion(question)
      }
    }
  }

  const handleIngestUrl = async (e) => {
    e.preventDefault()
    if (!urlInput.trim()) {
      toast.error('Enter one or more http(s) links')
      return
    }
    const requestChatId = activeChatId
    try {
      setIngestingUrl(true)
      const res = await ingestUrl({
        url: urlInput.trim(),
        chatId: requestChatId || undefined,
        createChat: !requestChatId,
        category: 'Web Articles'
      })
      const data = res.data || {}
      const resolvedChatId = data.chatId || requestChatId
      const stillOnSameChat = activeChatIdRef.current === requestChatId

      const items = data.results || []
      const errs = data.errors || []

      if (items.length > 0) {
        const primary = items[0]
        const art = primary.article || {}
        const lowTextHint =
          (primary.estimatedTokens || 0) < 12
            ? ' (limited static text; if this page requires JS/login, paste text directly)'
            : ''
        const msg =
          primary.status === 'skipped_unchanged'
            ? `Already added "${art.title}"`
            : `Added "${art.title}"${lowTextHint}`
        toast.success(`Added "${art.title}"`)
        if (stillOnSameChat) {
          if (data.chatId && data.chatId !== requestChatId) {
            setActiveChatId(data.chatId)
          }
          if (data.chatTitle) {
            setActiveChatTitle(data.chatTitle)
          }
          setMessages((prev) => [
            ...prev,
            {
              _id: `sys-${Date.now()}`,
              role: 'system',
              content: msg,
              createdAt: new Date().toISOString()
            }
          ])
          if (resolvedChatId === requestChatId) {
            refreshUploads(resolvedChatId)
          }
        }
        setUrlInput('')
        setShowUrlBar(false)
        loadChatsList(false)
      }
      if (errs.length > 0) {
        toast.warning(errs[0].error)
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to read link'))
    } finally {
      setIngestingUrl(false)
    }
  }

  const handleFileChange = async (e) => {
    const selectedFiles = Array.from(e.target.files || [])
    if (selectedFiles.length === 0) return

    const forbidden = selectedFiles.find((f) =>
      FORBIDDEN_ARCHIVES.some((ext) => f.name.toLowerCase().endsWith(ext))
    )
    if (forbidden) {
      toast.error(
        `Archive files like "${forbidden.name}" (.zip, .7z, .rar, .tar, .gz) are not allowed. Upload extracted files instead.`
      )
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    const requestChatId = activeChatId
    const formData = new FormData()
    for (const file of selectedFiles) {
      formData.append('files', file)
    }
    formData.append('category', 'Documents')
    if (requestChatId) {
      formData.append('chatId', requestChatId)
    } else {
      formData.append('createChat', 'true')
    }

    try {
      setUploadingDocs(true)
      const res = await ingestDocuments(formData)
      const data = res.data || {}
      const resolvedChatId = data.chatId || requestChatId
      const stillOnSameChat = activeChatIdRef.current === requestChatId

      const items = data.results || []
      const errs = data.errors || []
      if (stillOnSameChat) {
        if (data.chatId && data.chatId !== requestChatId) {
          setActiveChatId(data.chatId)
        }
        if (data.chatTitle) {
          setActiveChatTitle(data.chatTitle)
        }
      }
      for (const item of items) {
        const art = item.article || {}
        const msg =
          item.status === 'skipped_unchanged'
            ? `Already added "${art.fileName || art.title}"`
            : `Added "${art.fileName || art.title}"`
        toast.success(msg)
        if (stillOnSameChat) {
          setMessages((prev) => [
            ...prev,
            {
              _id: `sys-${Date.now()}-${art._id}`,
              role: 'system',
              content: msg,
              createdAt: new Date().toISOString()
            }
          ])
        }
      }
      for (const fErr of errs) {
        toast.warning(`${fErr.fileName}: ${fErr.error}`)
      }
      loadChatsList(false)
      if (stillOnSameChat && resolvedChatId === requestChatId) {
        refreshUploads(resolvedChatId)
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to upload file'))
    } finally {
      setUploadingDocs(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDeleteUpload = async (id) => {
    try {
      await deleteUpload(id)
      toast.info('Removed source from this chat')
      refreshUploads(activeChatId)
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to remove source'))
    }
  }

  const currentWords = countWords(question)

  return (
    <div className="chatgpt-workspace d-flex flex-column flex-grow-1 position-relative bg-white">
      {/* Collapsible Attached Sources Drawer */}
      {showUploadsDrawer && (
        <div className="border-bottom bg-light px-3 px-md-4 py-3" data-testid="uploads-drawer">
          <div className="chat-centered-column">
            <div className="d-flex justify-content-between align-items-center mb-2">
              <span className="fw-semibold small text-dark">
                Attached Files &amp; Links ({uploadStats.count})
              </span>
              <button
                type="button"
                className="btn-close btn-sm"
                aria-label="Close uploads drawer"
                onClick={() => setShowUploadsDrawer(false)}
              />
            </div>

            {uploads.length === 0 ? (
              <p className="text-muted small mb-0">
                No files or links attached to this chat yet.
              </p>
            ) : (
              <div className="table-responsive" style={{ maxHeight: '200px' }}>
                <table className="table table-sm align-middle mb-0 bg-white rounded-3 overflow-hidden">
                  <thead>
                    <tr className="small text-muted">
                      <th>Name</th>
                      <th>Type</th>
                      <th className="text-end">Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {uploads.map((u) => (
                      <tr key={u._id} className="small">
                        <td className="fw-medium text-truncate" style={{ maxWidth: '340px' }}>
                          {u.fileName || u.title}
                        </td>
                        <td>
                          <span className="badge bg-light text-secondary border text-capitalize">
                            {u.originType}
                          </span>
                        </td>
                        <td className="text-end">
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm py-0 px-2"
                            onClick={() => handleDeleteUpload(u._id)}
                          >
                            <BsTrash3 size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Editorial Chat Stream */}
      <div
        className="flex-grow-1 overflow-y-auto px-3 px-md-4 py-4 custom-chat-scroll bg-white"
        data-testid="chat-messages-container"
      >
        <div className="chat-centered-column d-flex flex-column gap-4 min-h-100">
          {loadingMessages ? (
            <div className="my-auto text-center py-5">
              <LoadingSpinner message="Loading conversation..." />
            </div>
          ) : messages.length === 0 ? (
            <div className="my-auto text-center py-5 px-2">
              <div className="chatgpt-hero-emblem mx-auto mb-3">
                <BsStars size={22} />
              </div>
              <h2 className="fw-semibold text-dark mb-2" style={{ fontSize: '1.65rem', letterSpacing: '-0.02em' }}>
                What can I help with?
              </h2>
              <p className="text-muted small mx-auto mb-4" style={{ maxWidth: '500px' }}>
                Upload any file (except archives), add a website link, or paste &gt;100 words to save as <code>.txt</code> and ask questions with minimal token usage.
              </p>

              <div className="d-flex flex-wrap justify-content-center gap-2 mb-3">
                <button
                  type="button"
                  className="btn btn-dark btn-sm rounded-pill px-3 py-2 d-inline-flex align-items-center gap-2"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <BsPaperclip size={15} />
                  <span>Attach File</span>
                </button>
                <button
                  type="button"
                  className="btn btn-light border btn-sm rounded-pill px-3 py-2 d-inline-flex align-items-center gap-2"
                  onClick={() => setShowUrlBar(true)}
                >
                  <BsLink45Deg size={16} />
                  <span>Add Website Link</span>
                </button>
              </div>

              <div className="d-flex flex-wrap justify-content-center gap-2 mt-2">
                {STARTER_PROMPTS.map((sample, i) => (
                  <button
                    type="button"
                    key={i}
                    className="chatgpt-suggestion-pill"
                    onClick={() => submitQuestion(sample)}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'system') {
                return (
                  <div key={msg._id} className="d-flex justify-content-center">
                    <div className="chatgpt-system-pill">
                      {msg.content}
                    </div>
                  </div>
                )
              }

              if (msg.role === 'user') {
                return (
                  <div key={msg._id} className="d-flex justify-content-end">
                    <div className="chatgpt-user-bubble">
                      {msg.content}
                    </div>
                  </div>
                )
              }

              const ts = msg.tokenStats
              return (
                <div key={msg._id} className="d-flex justify-content-start align-items-start gap-3" data-testid="ask-result-card">
                  <div className="chatgpt-ai-avatar flex-shrink-0 mt-1">
                    <BsStars size={13} />
                  </div>

                  <div className="flex-grow-1 min-w-0">
                    {/* Optional Policy Violation Tag */}
                    {msg.policyViolation && (
                      <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                        <span
                          className="badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill d-inline-flex align-items-center gap-1"
                          data-testid="ask-policy-violation-banner"
                        >
                          <BsShieldLockFill size={11} /> Blocked by My AI Policies
                        </span>
                      </div>
                    )}

                    {/* Optional Refined / Typo Notice */}
                    {(msg.promptModified ||
                      (Array.isArray(msg.typoCorrections) && msg.typoCorrections.length > 0)) && (
                      <div
                        className="mb-2 px-2 py-1 rounded-3 bg-light border text-muted d-inline-flex flex-wrap align-items-center gap-2"
                        style={{ fontSize: '0.75rem' }}
                        data-testid="typo-correction-badge"
                      >
                        {Array.isArray(msg.typoCorrections) && msg.typoCorrections.length > 0 && (
                          <span>
                            Typo fix:{' '}
                            {msg.typoCorrections.map((c, idx) => (
                              <span key={`${c.from}-${idx}`}>
                                {idx > 0 ? ', ' : ''}
                                <code>{c.from}</code> &rarr; <code>{c.to}</code>
                              </span>
                            ))}
                          </span>
                        )}
                        {msg.promptModified && msg.normalizedQuestion && (
                          <span>
                            Refined: <em>&ldquo;{msg.normalizedQuestion}&rdquo;</em>
                          </span>
                        )}
                      </div>
                    )}

                    {msg.policyViolation ? (
                      <div className="alert alert-danger py-2 px-3 mb-0 small rounded-3" data-testid="ask-answer-text">
                        <strong>Policy Violation{msg.violatedPolicy ? ` (${msg.violatedPolicy})` : ''}:</strong>{' '}
                        {msg.content}
                      </div>
                    ) : (
                      <div>
                        <div className="chatgpt-assistant-text" data-testid="ask-answer-text">
                          {msg.content}
                        </div>
                        <CitationList citations={msg.citations || []} />
                        {ts && typeof ts.savingsPercent === 'number' && ts.savingsPercent > 0 && (
                          <div className="mt-2 d-flex align-items-center gap-2">
                            <span
                              className="chatgpt-savings-pill"
                              data-testid="token-savings-badge"
                            >
                              {ts.savingsPercent}% tokens saved
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}

          {sending && (
            <div className="d-flex justify-content-start align-items-center gap-3">
              <div className="chatgpt-ai-avatar flex-shrink-0">
                <BsStars size={13} />
              </div>
              <div className="text-muted small">Thinking...</div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Docked ChatGPT Composer */}
      <div className="chatgpt-composer-dock px-3 px-md-4 pt-2 pb-3 bg-white">
        <div className="chat-centered-column">
          {/* Quick Attached Sources Strip */}
          {uploads.length > 0 && (
            <div className="d-flex flex-wrap align-items-center gap-1 mb-2">
              {uploads.slice(0, 4).map((u) => (
                <button
                  key={u._id}
                  type="button"
                  onClick={() => setShowUploadsDrawer(true)}
                  className="chatgpt-source-chip"
                  title={u.fileName || u.title}
                >
                  <BsFileEarmarkText className="text-secondary flex-shrink-0" size={12} />
                  <span className="text-truncate">{u.fileName || u.title}</span>
                </button>
              ))}
              {uploads.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowUploadsDrawer(true)}
                  className="chatgpt-source-chip"
                >
                  +{uploads.length - 4} more
                </button>
              )}
            </div>
          )}

          {/* Interactive Prompt Correction Preview (Accept or Reject) */}
          {pendingRefinement && (
            <div
              className="mb-2 p-3 rounded-4 bg-white border shadow-sm"
              style={{ borderColor: '#d4d4d8' }}
              data-testid="prompt-refinement-banner"
            >
              <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                <div className="small fw-semibold text-dark d-flex align-items-center gap-1">
                  <BsStars size={13} />
                  <span>Suggested prompt correction</span>
                </div>
                <button
                  type="button"
                  className="btn-close btn-sm"
                  aria-label="Dismiss refinement"
                  onClick={() => setPendingRefinement(null)}
                />
              </div>

              <div className="small text-muted mb-1">
                Original: <span className="text-decoration-line-through">{pendingRefinement.original}</span>
              </div>

              <div className="small fw-semibold text-dark mb-2" data-testid="refined-prompt-preview">
                Suggested: &ldquo;{pendingRefinement.normalized}&rdquo;
              </div>

              {Array.isArray(pendingRefinement.corrections) && pendingRefinement.corrections.length > 0 && (
                <div className="d-flex flex-wrap gap-1 mb-2">
                  {pendingRefinement.corrections.map((c, idx) => (
                    <span key={`${c.from}-${idx}`} className="badge bg-light text-secondary border fw-normal">
                      {c.from} &rarr; {c.to}
                    </span>
                  ))}
                </div>
              )}

              <div className="d-flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn btn-dark btn-sm rounded-pill px-3"
                  onClick={() =>
                    executeSend(pendingRefinement.normalized, {
                      skipRefine: true,
                      acceptedFrom: pendingRefinement.original,
                      corrections: pendingRefinement.corrections
                    })
                  }
                  data-testid="accept-refinement-btn"
                >
                  Accept &amp; Send
                </button>
                <button
                  type="button"
                  className="btn btn-light border btn-sm rounded-pill px-3"
                  onClick={() => executeSend(pendingRefinement.original, { skipRefine: true })}
                  data-testid="reject-refinement-btn"
                >
                  Reject (Use Original)
                </button>
              </div>
            </div>
          )}

          {/* Expandable URL Input Bar */}
          {showUrlBar && (
            <form
              onSubmit={handleIngestUrl}
              className="d-flex gap-2 mb-2 bg-light p-2 rounded-4 border"
              style={{ borderColor: '#e4e4e7' }}
            >
              <input
                type="text"
                className="form-control form-control-sm border-0 bg-transparent shadow-none"
                placeholder="Paste a website link (https://...)"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                disabled={ingestingUrl}
                data-testid="ingest-url-input"
              />
              <button
                type="submit"
                className="btn btn-dark btn-sm flex-shrink-0 px-3 rounded-pill"
                disabled={ingestingUrl}
                data-testid="ingest-url-submit-btn"
              >
                {ingestingUrl ? 'Reading...' : 'Add Link'}
              </button>
              <button
                type="button"
                className="btn btn-light btn-sm rounded-pill border"
                onClick={() => setShowUrlBar(false)}
              >
                Cancel
              </button>
            </form>
          )}

          <input
            ref={fileInputRef}
            type="file"
            className="d-none"
            multiple
            onChange={handleFileChange}
            data-testid="ingest-file-input"
          />

          <form onSubmit={handleSubmit} className="chatgpt-composer-pill">
            <textarea
              ref={textareaRef}
              id="ask-question"
              rows={1}
              className="form-control chatgpt-composer-textarea border-0 shadow-none bg-transparent"
              placeholder="Ask anything, attach files, add a link, or paste >100 words..."
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value)
                if (pendingRefinement) setPendingRefinement(null)
              }}
              onPaste={handleComposerPaste}
              onKeyDown={handleKeyDown}
              disabled={sending || uploadingDocs || refiningPrompt}
              data-testid="ask-question-input"
            />

            <div className="d-flex justify-content-between align-items-center gap-2 pt-2">
              <div className="d-flex align-items-center gap-2">
                <button
                  type="button"
                  className="btn btn-sm rounded-pill chatgpt-tool-btn d-inline-flex align-items-center gap-1"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingDocs}
                  title="Attach any file except .zip/.7z archives"
                  data-testid="upload-doc-btn"
                >
                  <BsPaperclip size={15} />
                  <span>{uploadingDocs ? 'Uploading...' : 'Attach'}</span>
                </button>

                <button
                  type="button"
                  className={`btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 ${
                    showUrlBar ? 'btn-dark text-white' : 'chatgpt-tool-btn'
                  }`}
                  onClick={() => setShowUrlBar((p) => !p)}
                  title="Add a website link"
                  data-testid="toggle-url-bar-btn"
                >
                  <BsLink45Deg size={16} />
                  <span>Link</span>
                </button>
              </div>

              <div className="d-flex align-items-center gap-2">
                {currentWords > 100 && (
                  <span className="badge bg-light text-secondary border rounded-pill fw-normal">
                    {currentWords} words &rarr; .txt
                  </span>
                )}

                <button
                  type="submit"
                  className="btn rounded-circle d-inline-flex align-items-center justify-content-center chatgpt-black-send-btn"
                  disabled={sending || uploadingDocs || refiningPrompt || !question.trim()}
                  title={
                    refiningPrompt
                      ? 'Checking spelling...'
                      : currentWords > 100
                        ? 'Save as .txt'
                        : 'Send'
                  }
                  data-testid="ask-submit-btn"
                >
                  {refiningPrompt || sending ? (
                    <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" />
                  ) : (
                    <BsArrowUp size={17} />
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

export default AskAI
