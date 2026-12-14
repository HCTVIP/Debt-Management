import { useEffect, useRef } from 'react'

/** Hộp xác nhận (thay cho confirm() của trình duyệt). `onResult(true | false)`. */
export default function ConfirmDialog({ title, message, ok = 'Đồng ý', cancel = 'Huỷ', danger, onResult }) {
  const cancelRef = useRef()
  useEffect(() => {
    cancelRef.current?.focus() // mặc định chọn "Huỷ" để tránh bấm nhầm Enter
    const onKey = (e) => e.key === 'Escape' && onResult(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onResult])
  return (
    <div className="dlg-bg" onClick={(e) => e.target === e.currentTarget && onResult(false)}>
      <div className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" aria-describedby="dlg-msg">
        <div className={'dlg-ico' + (danger ? ' dan' : '')} aria-hidden="true">{danger ? '!' : '?'}</div>
        <h2 id="dlg-title">{title || (danger ? 'Xác nhận xoá' : 'Xác nhận')}</h2>
        <p id="dlg-msg">{message}</p>
        <div className="acts">
          <button type="button" ref={cancelRef} className="btn sec" onClick={() => onResult(false)}>{cancel}</button>
          <button type="button" className={'btn' + (danger ? ' dan' : '')} onClick={() => onResult(true)}>{ok}</button>
        </div>
      </div>
    </div>
  )
}
