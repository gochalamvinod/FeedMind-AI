import React, { useEffect } from 'react'

const ConfirmModal = ({
  show,
  onClose,
  onConfirm,
  title = 'Confirm Action',
  message = 'Are you sure you want to proceed? This action cannot be undone.',
  confirmText = 'Delete',
  cancelText = 'Cancel',
  confirmVariant = 'danger'
}) => {
  useEffect(() => {
    if (!show) return undefined
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [show, onClose])

  if (!show) return null

  return (
    <div
      className="modal fade show d-block"
      tabIndex="-1"
      role="dialog"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', zIndex: 1060 }}
      aria-modal="true"
      data-testid="confirm-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="modal-dialog modal-dialog-centered" role="document">
        <div className="modal-content shadow border-0">
          <div className="modal-header border-bottom-0 pb-1">
            <h5 className="modal-title fw-semibold text-dark">{title}</h5>
            <button
              type="button"
              className="btn-close"
              aria-label="Close"
              onClick={onClose}
            ></button>
          </div>
          <div className="modal-body py-3">
            <p className="text-secondary mb-0">{message}</p>
          </div>
          <div className="modal-footer border-top-0 pt-1">
            <button
              type="button"
              className="btn btn-outline-secondary px-3"
              onClick={onClose}
              data-testid="confirm-modal-cancel-btn"
            >
              {cancelText}
            </button>
            <button
              type="button"
              className={`btn btn-${confirmVariant} px-4`}
              onClick={() => {
                onConfirm()
                onClose()
              }}
              data-testid="confirm-modal-confirm-btn"
            >
              {confirmText}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ConfirmModal
