import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import {
  loginUser,
  registerUser,
  getMe,
  updatePreferences,
  extractErrorMessage
} from '../services/api'

const AuthContext = createContext(null)

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => localStorage.getItem('token') || null)
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('user')
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem('token')))

  const clearSession = useCallback(() => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    setToken(null)
    setUser(null)
  }, [])

  useEffect(() => {
    let active = true
    const initAuth = async () => {
      const savedToken = localStorage.getItem('token')
      if (!savedToken) {
        if (active) setLoading(false)
        return
      }

      try {
        const res = await getMe()
        const userData = res.data?.user || res.data
        if (active && userData) {
          setUser(userData)
          setToken(savedToken)
          localStorage.setItem('user', JSON.stringify(userData))
        }
      } catch {
        if (active) {
          clearSession()
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    initAuth()
    return () => {
      active = false
    }
  }, [clearSession])

  const login = async (email, password) => {
    try {
      const res = await loginUser({ email, password })
      const { token: newToken, user: userData } = res.data || {}
      if (!newToken || !userData) {
        return { success: false, error: 'Invalid server response' }
      }
      localStorage.setItem('token', newToken)
      localStorage.setItem('user', JSON.stringify(userData))
      setToken(newToken)
      setUser(userData)
      return { success: true, user: userData }
    } catch (err) {
      return {
        success: false,
        error: extractErrorMessage(err, 'Invalid credentials. Please try again.')
      }
    }
  }

  const register = async ({
    name,
    email,
    password,
    followedTopics = [],
    adminInviteCode = ''
  }) => {
    try {
      const payload = {
        name,
        email,
        password,
        followedTopics
      }
      if (adminInviteCode && adminInviteCode.trim()) {
        payload.role = 'admin'
        payload.adminInviteCode = adminInviteCode.trim()
      }

      const res = await registerUser(payload)
      const { token: newToken, user: userData } = res.data || {}
      if (!newToken || !userData) {
        return { success: false, error: 'Invalid server response' }
      }
      localStorage.setItem('token', newToken)
      localStorage.setItem('user', JSON.stringify(userData))
      setToken(newToken)
      setUser(userData)
      return { success: true, user: userData }
    } catch (err) {
      return {
        success: false,
        error: extractErrorMessage(err, 'Registration failed. Please try again.')
      }
    }
  }

  const updateUserPreferences = async (followedTopics) => {
    try {
      const res = await updatePreferences(followedTopics)
      const updatedUser = res.data?.user || { ...user, followedTopics }
      setUser(updatedUser)
      localStorage.setItem('user', JSON.stringify(updatedUser))
      return { success: true, user: updatedUser }
    } catch (err) {
      return {
        success: false,
        error: extractErrorMessage(err, 'Failed to update followed topics')
      }
    }
  }

  const logout = () => {
    clearSession()
  }

  const value = {
    user,
    token,
    loading,
    isAuthenticated: Boolean(token && user),
    login,
    register,
    updateUserPreferences,
    logout
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthContext
