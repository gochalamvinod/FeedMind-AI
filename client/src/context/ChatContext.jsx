import React, { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { toast } from 'react-toastify'
import {
  getChats,
  createChat,
  getChat,
  deleteChat,
  getMyUploads,
  extractErrorMessage
} from '../services/api'
import { useAuth } from './AuthContext'

const ChatContext = createContext(null)

export const ChatProvider = ({ children }) => {
  const { isAuthenticated } = useAuth()

  const [chats, setChats] = useState([])
  const [activeChatId, setActiveChatId] = useState(null)
  const [activeChatTitle, setActiveChatTitle] = useState('New Chat')
  const [messages, setMessages] = useState([])
  const [loadingChats, setLoadingChats] = useState(true)
  const [loadingMessages, setLoadingMessages] = useState(false)

  const [uploads, setUploads] = useState([])
  const [uploadStats, setUploadStats] = useState({ count: 0, totalCleanTokens: 0, totalChunks: 0 })
  const [showUploadsDrawer, setShowUploadsDrawer] = useState(false)

  const refreshUploads = useCallback(async (targetChatId) => {
    if (!isAuthenticated) return
    const chatKey = targetChatId === undefined ? activeChatId : targetChatId
    if (!chatKey) {
      setUploads([])
      setUploadStats({ count: 0, totalCleanTokens: 0, totalChunks: 0 })
      return
    }
    try {
      const res = await getMyUploads({ chatId: chatKey })
      setUploads(res.data?.uploads || [])
      setUploadStats(res.data?.stats || { count: 0, totalCleanTokens: 0, totalChunks: 0 })
    } catch {
      // Non-blocking background sync
    }
  }, [isAuthenticated, activeChatId])

  const loadChatMessages = useCallback(async (chatId) => {
    if (!chatId) {
      setActiveChatId(null)
      setActiveChatTitle('New Chat')
      setMessages([])
      return
    }
    try {
      setLoadingMessages(true)
      const res = await getChat(chatId)
      const chat = res.data?.chat
      if (chat) {
        setActiveChatId(chat._id)
        setActiveChatTitle(chat.title || 'New Chat')
        setMessages(chat.messages || [])
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to load chat history'))
    } finally {
      setLoadingMessages(false)
    }
  }, [])

  const loadChatsList = useCallback(
    async (selectFirst = false) => {
      if (!isAuthenticated) return
      try {
        setLoadingChats(true)
        const res = await getChats()
        const list = res.data?.chats || []
        setChats(list)
        if (selectFirst && list.length > 0) {
          await loadChatMessages(list[0]._id)
        }
      } catch (err) {
        toast.error(extractErrorMessage(err, 'Failed to load saved chats'))
      } finally {
        setLoadingChats(false)
      }
    },
    [isAuthenticated, loadChatMessages]
  )

  useEffect(() => {
    if (isAuthenticated) {
      loadChatsList(true)
    } else {
      setChats([])
      setActiveChatId(null)
      setActiveChatTitle('New Chat')
      setMessages([])
      setUploads([])
      setUploadStats({ count: 0, totalCleanTokens: 0, totalChunks: 0 })
    }
  }, [isAuthenticated, loadChatsList])

  useEffect(() => {
    if (isAuthenticated) {
      refreshUploads(activeChatId)
    }
  }, [isAuthenticated, activeChatId, refreshUploads])

  const handleNewChat = useCallback(async () => {
    try {
      const res = await createChat({ title: 'New Chat' })
      const created = res.data?.chat
      if (created) {
        setChats((prev) => [
          {
            _id: created._id,
            title: created.title,
            category: created.category,
            messageCount: 0,
            updatedAt: created.updatedAt
          },
          ...prev
        ])
        setActiveChatId(created._id)
        setActiveChatTitle(created.title)
        setMessages([])
        setShowUploadsDrawer(false)
      }
      return created
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to create new chat'))
      return null
    }
  }, [])

  const handleDeleteChat = useCallback(
    async (e, chatId) => {
      if (e) e.stopPropagation()
      try {
        await deleteChat(chatId)
        setChats((prev) => prev.filter((c) => c._id !== chatId))
        if (activeChatId === chatId) {
          setActiveChatId(null)
          setActiveChatTitle('New Chat')
          setMessages([])
        }
        toast.info('Chat deleted')
      } catch (err) {
        toast.error(extractErrorMessage(err, 'Failed to delete chat'))
      }
    },
    [activeChatId]
  )

  return (
    <ChatContext.Provider
      value={{
        chats,
        activeChatId,
        activeChatTitle,
        messages,
        loadingChats,
        loadingMessages,
        uploads,
        uploadStats,
        showUploadsDrawer,
        setActiveChatId,
        setActiveChatTitle,
        setMessages,
        setShowUploadsDrawer,
        loadChatsList,
        loadChatMessages,
        handleNewChat,
        handleDeleteChat,
        refreshUploads
      }}
    >
      {children}
    </ChatContext.Provider>
  )
}

export const useChat = () => {
  const ctx = useContext(ChatContext)
  if (!ctx) {
    throw new Error('useChat must be used within ChatProvider')
  }
  return ctx
}
