import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from './App'
import ConfirmModal from './components/common/ConfirmModal'
import { resolveArticleTarget } from './utils/helpers'

import * as api from './services/api'

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    getMe: vi.fn().mockRejectedValue(new Error('No token')),
    loginUser: vi.fn(),
    registerUser: vi.fn(),
    getChats: vi.fn().mockResolvedValue({ data: { chats: [] } }),
    getMyUploads: vi.fn().mockResolvedValue({
      data: { uploads: [], stats: { count: 0, totalCleanTokens: 0, totalChunks: 0 } }
    })
  }
})

describe('FeedMind AI Frontend App', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('renders login page for unauthenticated users', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>
    )
    expect(screen.getByRole('heading', { name: /FeedMind AI/i })).toBeInTheDocument()
    expect(screen.getByTestId('login-submit-btn')).toBeInTheDocument()
  })

  it('renders registration page with followed topic selector', () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <App />
      </MemoryRouter>
    )
    expect(screen.getByText(/Create Your FeedMind Account/i)).toBeInTheDocument()
    expect(screen.getByTestId('register-submit-btn')).toBeInTheDocument()
  })

  it('redirects unauthenticated reader away from /admin to /login', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <App />
      </MemoryRouter>
    )
    expect(screen.getByTestId('login-submit-btn')).toBeInTheDocument()
  })

  it('renders ChatGPT-style chat UI at / without Feed/Search/Digest/Bookmarks nav', async () => {
    localStorage.setItem('token', 'fake-jwt-token')
    vi.mocked(api.getMe).mockResolvedValueOnce({
      data: { user: { _id: 'u1', name: 'Vinod', email: 'v@test.com', role: 'reader' } }
    })

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    )

    expect(await screen.findByTestId('new-chat-btn')).toBeInTheDocument()
    expect(screen.getByTestId('ask-question-input')).toBeInTheDocument()
    expect(screen.queryByTestId('nav-feed')).not.toBeInTheDocument()
    expect(screen.queryByTestId('nav-search')).not.toBeInTheDocument()
    expect(screen.queryByTestId('nav-digest')).not.toBeInTheDocument()
    expect(screen.queryByTestId('nav-bookmarks')).not.toBeInTheDocument()
  })

  it('resolves local /doc links internally and external links externally', () => {
    expect(
      resolveArticleTarget({ articleId: '674f1234567890abcdef1234', url: 'http://localhost:10000/doc/674f1234567890abcdef1234' })
    ).toEqual({ isLocal: true, to: '/doc/674f1234567890abcdef1234' })

    expect(
      resolveArticleTarget({ articleId: 'a1', url: 'https://news.example.com/story' })
    ).toEqual({ isLocal: false, href: 'https://news.example.com/story' })
  })

  it('closes ConfirmModal when Escape key is pressed', () => {
    const onClose = vi.fn()
    render(<ConfirmModal show onClose={onClose} onConfirm={vi.fn()} />)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
