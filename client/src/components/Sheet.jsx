import { useEffect, useRef, useState } from 'react'

/**
 * Hộp thoại: trên điện thoại trượt từ dưới lên (có thanh nắm, kéo xuống để đóng),
 * trên máy tính hiện giữa màn hình. Có nút ✕, phím Esc và bấm nền mờ để đóng.
 */
export default function Sheet({ onClose, children }) {
  const [closing, setClosing] = useState(false)
  const [dy, setDy] = useState(0)
  const start = useRef(null)

  const close = () => {
    setClosing(true)
    setTimeout(onClose, 180)
  }
  // Esc đóng hộp thoại trên cùng (hộp xác nhận tự xử lý Esc của nó trước)
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || document.querySelector('.dlg-bg')) return
      const all = document.querySelectorAll('.sheet-bg')
      if (all[all.length - 1] === bgRef.current) closeRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const bgRef = useRef()

  const down = (e) => (start.current = e.touches[0].clientY)
  const move = (e) => {
    if (start.current == null) return
    setDy(Math.max(0, e.touches[0].clientY - start.current))
  }
  const up = () => {
    if (dy > 110) close()
    else setDy(0)
    start.current = null
  }
  return (
    <div ref={bgRef} className={'sheet-bg' + (closing ? ' closing' : '')} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet" role="dialog" aria-modal="true" style={dy ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}>
        <div className="grabber" onTouchStart={down} onTouchMove={move} onTouchEnd={up}>
          <span />
        </div>
        <button type="button" className="sheet-x" onClick={close} aria-label="Đóng">✕</button>
        {children}
      </div>
    </div>
  )
}
