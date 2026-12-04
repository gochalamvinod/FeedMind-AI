import React, { useState, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  BsList,
  BsPersonCircle,
  BsBoxArrowRight,
  BsFolder2Open,
  BsShieldCheck,
  BsArrowLeft
} from 'react-icons/bs'
import { useAuth } from '../../context/AuthContext'
import { useChat } from '../../context/ChatContext'

const Navbar = ({ onToggleSidebar }) => {
  const { user, logout } = useAuth()
  const { activeChatTitle, uploadStats, showUploadsDrawer, setShowUploadsDrawer } = useChat()
  const location = useLocation()
  const navigate = useNavigate()
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const menuContainerRef = useRef(null)

  useEffect(() => {
    if (!userMenuOpen) return undefined
    const handleClickOutside = (e) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target)) {
        setUserMenuOpen(false)
      }
    }
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [userMenuOpen])

  const isAdmin = user?.role === 'admin'
  const onAdminPage = location.pathname.startsWith('/admin')

  const handleLogout = () => {
    setUserMenuOpen(false)
    logout()
    navigate('/login')
  }

  return (
    <nav className="navbar navbar-expand-lg chatgpt-navbar px-3 px-lg-4 border-bottom sticky-top bg-white">
      <div className="container-fluid px-0 d-flex justify-content-between align-items-center gap-2">
        <div className="d-flex align-items-center gap-2 min-w-0">
          <button
            type="button"
            className="btn btn-light d-lg-none p-0 d-flex align-items-center justify-content-center border rounded-3 text-dark flex-shrink-0"
            onClick={onToggleSidebar}
            aria-label="Toggle navigation sidebar"
            data-testid="mobile-menu-toggle"
            style={{ width: '36px', height: '36px', borderColor: '#e4e4e7', backgroundColor: '#fafafa' }}
          >
            <BsList size={19} className="text-dark" />
          </button>

          {onAdminPage ? (
            <div className="d-flex align-items-center gap-2 min-w-0">
              <Link
                to="/"
                className="btn btn-outline-secondary btn-sm rounded-pill d-inline-flex align-items-center gap-1"
              >
                <BsArrowLeft size={13} />
                <span>Back to Chat</span>
              </Link>
              <span className="fw-semibold text-dark small text-truncate">
                AI Policies &amp; System Console
              </span>
            </div>
          ) : (
            <span
              className="fw-semibold text-dark text-truncate"
              style={{ maxWidth: '340px', fontSize: '0.94rem' }}
              data-testid="navbar-chat-title"
            >
              {activeChatTitle || 'New Chat'}
            </span>
          )}
        </div>

        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          {!onAdminPage && (
            <button
              type="button"
              className={`btn btn-sm rounded-pill d-inline-flex align-items-center gap-1 py-1 px-3 ${
                showUploadsDrawer ? 'btn-dark text-white' : 'btn-light border text-dark'
              }`}
              onClick={() => setShowUploadsDrawer((p) => !p)}
              data-testid="toggle-uploads-drawer-btn"
              title="View attached files and links in this chat"
            >
              <BsFolder2Open size={14} />
              <span className="small fw-medium">Docs ({uploadStats.count})</span>
            </button>
          )}

          {isAdmin && !onAdminPage && (
            <Link
              to="/admin"
              className="btn btn-light border btn-sm rounded-pill d-none d-md-inline-flex align-items-center gap-1 py-1 px-3 text-decoration-none text-dark"
              data-testid="navbar-admin-link"
            >
              <BsShieldCheck size={14} />
              <span className="small fw-medium">Policies</span>
            </Link>
          )}

          <div className="position-relative" ref={menuContainerRef}>
            <button
              type="button"
              className="btn btn-light d-flex align-items-center gap-2 border-0 py-1 px-2 rounded-pill user-dropdown-btn"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              data-testid="user-menu-button"
            >
              <div className="user-avatar chatgpt-user-avatar">
                {user?.name ? user.name.charAt(0).toUpperCase() : <BsPersonCircle className="fs-5" />}
              </div>
              <span className="d-none d-sm-inline fw-medium text-dark small text-truncate me-1" style={{ maxWidth: '130px' }}>
                {user?.name || 'User'}
              </span>
            </button>

            {userMenuOpen && (
              <div
                className="dropdown-menu dropdown-menu-end show shadow-lg border mt-2 py-2 rounded-3"
                style={{ minWidth: '215px', maxWidth: 'calc(100vw - 24px)', position: 'absolute', right: 0, zIndex: 1050 }}
              >
                <div className="px-3 py-2 border-bottom">
                  <p className="mb-0 fw-semibold text-dark small">{user?.name || 'User'}</p>
                  <p className="mb-0 text-muted small text-truncate">{user?.email}</p>
                </div>

                {isAdmin && (
                  <Link
                    to="/admin"
                    className="dropdown-item d-flex align-items-center gap-2 py-2 small text-dark"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    <BsShieldCheck /> AI Policies &amp; Console
                  </Link>
                )}

                <button
                  type="button"
                  className="dropdown-item d-flex align-items-center gap-2 py-2 small text-danger"
                  onClick={handleLogout}
                  data-testid="logout-button"
                >
                  <BsBoxArrowRight /> Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  )
}

export default Navbar
