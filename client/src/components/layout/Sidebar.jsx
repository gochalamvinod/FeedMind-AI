import React from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  BsPlusLg,
  BsChatLeftText,
  BsTrash3,
  BsShieldCheck,
  BsX
} from 'react-icons/bs'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'
import { formatDateTime } from '../../utils/helpers'

const Sidebar = ({ mobileOpen, onCloseMobile }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const {
    chats,
    activeChatId,
    loadingChats,
    loadChatMessages,
    handleNewChat,
    handleDeleteChat
  } = useChat()

  const isAdmin = user?.role === 'admin'
  const onAdminPage = location.pathname.startsWith('/admin')

  const onStartNewChat = async () => {
    await handleNewChat()
    if (location.pathname !== '/' && location.pathname !== '/ask') {
      navigate('/')
    }
    if (onCloseMobile) onCloseMobile()
  }

  const onSelectChat = async (chatId) => {
    await loadChatMessages(chatId)
    if (location.pathname !== '/' && location.pathname !== '/ask') {
      navigate('/')
    }
    if (onCloseMobile) onCloseMobile()
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop d-lg-none"
          onClick={onCloseMobile}
          data-testid="sidebar-backdrop"
        />
      )}

      <aside
        className={`chatgpt-sidebar flex-column ${
          mobileOpen ? 'd-flex sidebar-mobile-show' : 'd-none d-lg-flex'
        }`}
        data-testid="app-sidebar"
      >
        {/* Top Brand & New Chat */}
        <div className="px-3 pt-3 pb-2">
          <div className="d-flex align-items-center justify-content-between mb-3">
            <div className="d-flex align-items-center gap-2 min-w-0">
              <div className="brand-dot-emblem">F</div>
              <span className="fw-semibold text-dark text-truncate" style={{ fontSize: '0.96rem', letterSpacing: '-0.01em' }}>
                FeedMind AI
              </span>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-light border-0 p-1 d-lg-none text-secondary"
              onClick={(e) => {
                e.stopPropagation()
                if (onCloseMobile) onCloseMobile()
              }}
              aria-label="Close navigation menu"
              data-testid="mobile-menu-close"
            >
              <BsX size={22} />
            </button>
          </div>

          <button
            type="button"
            onClick={onStartNewChat}
            className="btn w-100 d-flex align-items-center gap-2 px-3 py-2 chatgpt-new-chat-btn"
            data-testid="new-chat-btn"
          >
            <BsPlusLg size={14} className="flex-shrink-0" />
            <span className="fw-medium small">New chat</span>
          </button>
        </div>

        {/* Preserved Chat History List */}
        <div className="flex-grow-1 overflow-y-auto px-2 py-2 custom-chat-scroll">
          <div
            className="px-2 mb-2 text-uppercase fw-semibold"
            style={{ fontSize: '0.67rem', letterSpacing: '0.06em', color: '#71717a' }}
          >
            Recent chats
          </div>

          <div className="d-flex flex-column gap-1" data-testid="chat-history-list">
            {loadingChats ? (
              <div className="px-2 py-3 small text-muted">Loading...</div>
            ) : chats.length === 0 ? (
              <div className="px-2 py-3 small text-muted">
                No conversations yet.
              </div>
            ) : (
              chats.map((c) => {
                const isActive = !onAdminPage && c._id === activeChatId
                return (
                  <div
                    key={c._id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectChat(c._id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') onSelectChat(c._id)
                    }}
                    data-testid="chat-history-item"
                    className={`chatgpt-history-item d-flex align-items-center justify-content-between gap-2 px-2 py-2 ${
                      isActive ? 'active' : ''
                    }`}
                    title={c.title}
                  >
                    <div className="d-flex align-items-center gap-2 min-w-0 flex-grow-1 overflow-hidden">
                      <BsChatLeftText size={13} className="flex-shrink-0 text-secondary" />
                      <div className="min-w-0 flex-grow-1 overflow-hidden">
                        <div className="text-truncate small fw-medium text-dark">
                          {c.title}
                        </div>
                        <div
                          className="text-truncate text-muted"
                          style={{ fontSize: '0.68rem' }}
                        >
                          {c.messageCount} msgs &bull; {formatDateTime(c.updatedAt)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-1 chatgpt-delete-chat-btn flex-shrink-0"
                      aria-label="Delete chat"
                      onClick={(e) => handleDeleteChat(e, c._id)}
                      data-testid="delete-chat-btn"
                    >
                      <BsTrash3 size={12} />
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Clean Sidebar Footer */}
        <div className="p-2 border-top mt-auto" style={{ borderColor: '#e4e4e7' }}>
          {isAdmin && (
            <NavLink
              to="/admin"
              onClick={() => {
                if (onCloseMobile) onCloseMobile()
              }}
              data-testid="nav-admin"
              className={`d-flex align-items-center gap-2 px-3 py-2 rounded-3 text-decoration-none small fw-medium ${
                onAdminPage ? 'bg-dark text-white' : 'text-dark chatgpt-footer-link'
              }`}
            >
              <BsShieldCheck size={15} className="flex-shrink-0" />
              <span>AI Policies &amp; Console</span>
            </NavLink>
          )}
        </div>
      </aside>
    </>
  )
}

export default Sidebar
