import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'react-toastify'
import { BsNewspaper, BsPerson, BsEnvelope, BsLock, BsArrowRight, BsKey } from 'react-icons/bs'
import { useAuth } from '../context/AuthContext'
import { SUGGESTED_TOPICS } from '../utils/helpers'

function passwordStrength(pwd) {
  if (!pwd) return { label: '', pct: 0, cls: '' }
  let score = 0
  if (pwd.length >= 6) score++
  if (pwd.length >= 10) score++
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++
  if (/\d/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score++
  if (score <= 1) return { label: 'Weak', pct: 25, cls: 'strength-weak' }
  if (score === 2) return { label: 'Fair', pct: 50, cls: 'strength-fair' }
  if (score === 3) return { label: 'Good', pct: 75, cls: 'strength-good' }
  return { label: 'Strong', pct: 100, cls: 'strength-strong' }
}

const Register = () => {
  const navigate = useNavigate()
  const { register } = useAuth()

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    adminInviteCode: ''
  })
  const [selectedTopics, setSelectedTopics] = useState(['AI & Engineering', 'Technology'])
  const [showAdminCode, setShowAdminCode] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const toggleTopic = (topic) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
    )
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.name.trim() || !formData.email.trim() || !formData.password) {
      toast.error('Please fill in name, email, and password')
      return
    }
    if (formData.password.length < 6) {
      toast.error('Password must be at least 6 characters')
      return
    }

    try {
      setLoading(true)
      const res = await register({
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        followedTopics: selectedTopics,
        adminInviteCode: showAdminCode ? formData.adminInviteCode : ''
      })

      if (res.success) {
        toast.success('Account created! Welcome to FeedMind AI.')
        navigate(res.user?.role === 'admin' ? '/admin' : '/')
      } else {
        toast.error(res.error || 'Registration failed')
      }
    } finally {
      setLoading(false)
    }
  }

  const strength = passwordStrength(formData.password)

  return (
    <div className="container-fluid min-vh-100 d-flex align-items-center justify-content-center bg-light py-5">
      <div className="row w-100 justify-content-center">
        <div className="col-12 col-sm-10 col-md-8 col-lg-6 col-xl-5">
          <div className="card shadow-lg border-0 rounded-4 overflow-hidden">
            <div className="card-body p-4 p-sm-5">
              <div className="text-center mb-4">
                <div
                  className="d-inline-flex align-items-center justify-content-center bg-primary text-white rounded-circle shadow-sm mb-3"
                  style={{ width: '56px', height: '56px' }}
                >
                  <BsNewspaper size={24} />
                </div>
                <h3 className="fw-bold text-dark mb-1">Create Your FeedMind Account</h3>
                <p className="text-muted small mb-0">
                  Follow topics for personalized AI ranking and cited answers
                </p>
              </div>

              <form onSubmit={handleSubmit} noValidate>
                <div className="mb-3">
                  <label className="form-label fw-semibold text-secondary small" htmlFor="name">
                    Full Name
                  </label>
                  <div className="input-group">
                    <span className="input-group-text bg-white border-end-0 text-muted">
                      <BsPerson />
                    </span>
                    <input
                      type="text"
                      id="name"
                      name="name"
                      className="form-control border-start-0 ps-0"
                      placeholder="Alex Mercer"
                      value={formData.name}
                      onChange={handleChange}
                      data-testid="register-name-input"
                      required
                    />
                  </div>
                </div>

                <div className="mb-3">
                  <label className="form-label fw-semibold text-secondary small" htmlFor="email">
                    Email Address
                  </label>
                  <div className="input-group">
                    <span className="input-group-text bg-white border-end-0 text-muted">
                      <BsEnvelope />
                    </span>
                    <input
                      type="email"
                      id="email"
                      name="email"
                      className="form-control border-start-0 ps-0"
                      placeholder="alex@example.com"
                      value={formData.email}
                      onChange={handleChange}
                      data-testid="register-email-input"
                      required
                    />
                  </div>
                </div>

                <div className="mb-3">
                  <label className="form-label fw-semibold text-secondary small" htmlFor="password">
                    Password
                  </label>
                  <div className="input-group">
                    <span className="input-group-text bg-white border-end-0 text-muted">
                      <BsLock />
                    </span>
                    <input
                      type="password"
                      id="password"
                      name="password"
                      className="form-control border-start-0 ps-0"
                      placeholder="At least 6 characters"
                      value={formData.password}
                      onChange={handleChange}
                      data-testid="register-password-input"
                      required
                    />
                  </div>
                  {formData.password && (
                    <div className="password-strength-container">
                      <div className="strength-bar-track">
                        <div
                          className={`strength-bar-fill ${strength.cls}`}
                          style={{ width: `${strength.pct}%` }}
                        />
                      </div>
                      <small className="text-muted">Strength: {strength.label}</small>
                    </div>
                  )}
                </div>

                <div className="mb-3">
                  <label className="form-label fw-semibold text-secondary small">
                    Followed Topics (Personalizes your feed)
                  </label>
                  <div className="d-flex flex-wrap gap-2">
                    {SUGGESTED_TOPICS.slice(0, 6).map((topic) => (
                      <button
                        type="button"
                        key={topic}
                        className={`topic-pill ${selectedTopics.includes(topic) ? 'active' : ''}`}
                        onClick={() => toggleTopic(topic)}
                      >
                        {topic}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mb-4">
                  <button
                    type="button"
                    className="btn btn-link p-0 text-decoration-none small text-muted"
                    onClick={() => setShowAdminCode((prev) => !prev)}
                  >
                    {showAdminCode ? 'Hide Admin Invite Code' : 'Have an Admin Invite Code?'}
                  </button>
                  {showAdminCode && (
                    <div className="input-group mt-2">
                      <span className="input-group-text bg-white border-end-0 text-muted">
                        <BsKey />
                      </span>
                      <input
                        type="password"
                        name="adminInviteCode"
                        className="form-control border-start-0 ps-0"
                        placeholder="Optional admin invite code"
                        value={formData.adminInviteCode}
                        onChange={handleChange}
                        data-testid="register-admin-code-input"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="btn btn-primary w-100 py-2 fw-semibold d-flex align-items-center justify-content-center gap-2 shadow-sm"
                  disabled={loading}
                  data-testid="register-submit-btn"
                >
                  {loading ? (
                    <>
                      <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                      <span>Creating Account...</span>
                    </>
                  ) : (
                    <>
                      <span>Create Account</span>
                      <BsArrowRight />
                    </>
                  )}
                </button>
              </form>

              <div className="text-center mt-4 pt-3 border-top">
                <p className="text-muted small mb-0">
                  Already have an account?{' '}
                  <Link to="/login" className="fw-semibold text-primary text-decoration-none">
                    Sign in here
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default Register
