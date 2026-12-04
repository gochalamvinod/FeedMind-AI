import React from 'react'
import { Routes, Route, Navigate, Outlet } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { ChatProvider } from './context/ChatContext'
import Layout from './components/layout/Layout'
import LoadingSpinner from './components/common/LoadingSpinner'

import Login from './pages/Login'
import Register from './pages/Register'
import AskAI from './pages/AskAI'
import DocViewer from './pages/DocViewer'
import AdminConsole from './pages/AdminConsole'

const ProtectedLayout = () => {
  const { isAuthenticated, loading } = useAuth()

  if (loading) {
    return <LoadingSpinner fullPage message="Verifying session..." />
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }

  return (
    <ChatProvider>
      <Layout>
        <Outlet />
      </Layout>
    </ChatProvider>
  )
}

const PublicRoute = ({ children }) => {
  const { isAuthenticated, loading } = useAuth()

  if (loading) {
    return <LoadingSpinner fullPage message="Verifying session..." />
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />
  }

  return children
}

const AdminOnly = ({ children }) => {
  const { user } = useAuth()
  if (user?.role !== 'admin') {
    return <Navigate to="/" replace />
  }
  return children
}

const AppRoutes = () => {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicRoute>
            <Login />
          </PublicRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicRoute>
            <Register />
          </PublicRoute>
        }
      />

      <Route element={<ProtectedLayout />}>
        <Route path="/" element={<AskAI />} />
        <Route path="/ask" element={<AskAI />} />
        <Route path="/doc/:id" element={<DocViewer />} />
        <Route path="/feed" element={<Navigate to="/" replace />} />
        <Route path="/search" element={<Navigate to="/" replace />} />
        <Route path="/digest" element={<Navigate to="/" replace />} />
        <Route path="/bookmarks" element={<Navigate to="/" replace />} />
        <Route
          path="/admin"
          element={
            <AdminOnly>
              <AdminConsole />
            </AdminOnly>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}

export default App
