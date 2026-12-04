import React, { useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Navbar from './Navbar'
import Sidebar from './Sidebar'

const Layout = ({ children }) => {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const location = useLocation()
  const isChatRoute = location.pathname === '/' || location.pathname === '/ask'

  const handleToggleSidebar = () => {
    setMobileSidebarOpen((prev) => !prev)
  }

  const handleCloseMobile = () => {
    setMobileSidebarOpen(false)
  }

  return (
    <div className="app-container d-flex min-vh-100">
      <Sidebar mobileOpen={mobileSidebarOpen} onCloseMobile={handleCloseMobile} />

      <div className="main-wrapper d-flex flex-column flex-grow-1 min-vh-100">
        <Navbar onToggleSidebar={handleToggleSidebar} />

        <main className={`content-area flex-grow-1 p-0 ${isChatRoute ? 'd-flex flex-column chat-main-shell' : ''}`}>
          {isChatRoute ? (
            children || <Outlet />
          ) : (
            <div className="container-fluid px-3 px-md-4 py-4">
              {children || <Outlet />}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

export default Layout
