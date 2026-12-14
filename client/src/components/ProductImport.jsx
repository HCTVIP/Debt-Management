import { useRef, useState } from 'react'
import { api, apiDownload } from '../api'
import { useApp } from '../ctx'

const MAX_FILE = 2 * 1024 * 1024 // khớp giới hạn của server

// File -> base64 (bỏ phần "data:...;base64,")
const toBase64 = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('Không đọc được file'))
    r.readAsDataURL(file)
  })

const ErrorList = ({ errors }) => (
  <div className="imp-errs">
    {errors.map((e, i) => (
      <div className="imp-err" key={i}>
        <b>Dòng {e.line}</b>
        {e.name ? ` · ${e.name}` : ''}
        <div className="red">{e.reason}</div>
      </div>
    ))}
  </div>
)

/** Nhập hàng hóa từ file Excel: chọn file -> xem trước (chưa ghi) -> xác nhận ghi. */
export default function ProductImport({ close }) {
  const { run, reload, toast } = useApp()
  const fileRef = useRef()
  const [file, setFile] = useState(null) // { name, b64 }
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)

  const choose = run(async (e) => {
    const input = e.target
    const f = input.files?.[0]
    if (!f) return
    try {
      if (!/\.xlsx$/i.test(f.name)) throw new Error('Chỉ nhận file Excel .xlsx')
      if (f.size > MAX_FILE) throw new Error('File quá lớn (tối đa 2MB)')
      const b64 = await toBase64(f)
      setDone(null)
      setPreview(null)
      setFile({ name: f.name, b64 })
      setPreview(await api('/import/products', 'POST', { file: b64 }))
    } catch (err) {
      setFile(null)
      throw err
    } finally {
      input.value = ''
    }
  })
  const confirm = run(async () => {
    const r = await api('/import/products', 'POST', { file: file.b64, confirm: true })
    setDone(r)
    setPreview(null)
    reload()
    if (!r.errors.length) toast(`Đã nhập ${r.saved} hàng hóa`)
  })
  const sample = run(() => apiDownload('/import/products/template'))

  return (
    <div>
      <h2>Import Excel hàng hóa</h2>
      <p className="mut">
        Chọn file Excel (.xlsx) theo mẫu. Hệ thống kiểm tra từng dòng, dòng đúng được lưu, dòng sai bị bỏ qua kèm lý do.{' '}
        <span className="lnk" onClick={sample}>Tải file Excel mẫu</span>
      </p>
      <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={choose} />
      <button type="button" className="btn sec" onClick={() => fileRef.current.click()}>{file ? 'Chọn file khác' : 'Chọn file .xlsx'}</button>
      {file && <span className="mut imp-file"> {file.name}</span>}

      {preview && (
        <>
          <div className="imp-sum">
            <div><b>{preview.total}</b><small>Tổng số dòng</small></div>
            <div><b className="grn">{preview.valid}</b><small>Hợp lệ</small></div>
            <div><b className={preview.errors.length ? 'red' : ''}>{preview.errors.length}</b><small>Lỗi (bỏ qua)</small></div>
          </div>
          {preview.errors.length > 0 && (
            <>
              <h3>Dòng lỗi</h3>
              <ErrorList errors={preview.errors} />
            </>
          )}
          {preview.valid > 0 && (
            <div className="mut imp-note">Sẽ thêm {preview.valid} hàng hóa mới, ví dụ: {preview.preview.map((p) => p.name).join(', ')}{preview.valid > preview.preview.length ? '...' : ''}</div>
          )}
          <div className="acts">
            <button type="button" className="btn sec" onClick={close}>Huỷ</button>
            <button type="button" className="btn" disabled={!preview.valid} onClick={confirm}>Nhập {preview.valid} hàng hóa</button>
          </div>
        </>
      )}

      {done && (
        <>
          <div className="imp-sum">
            <div><b>{done.total}</b><small>Tổng số dòng</small></div>
            <div><b className="grn">{done.saved}</b><small>Đã lưu</small></div>
            <div><b className={done.errors.length ? 'red' : ''}>{done.errors.length}</b><small>Bỏ qua</small></div>
          </div>
          {done.errors.length > 0 && (
            <>
              <h3>Dòng bị bỏ qua</h3>
              <ErrorList errors={done.errors} />
            </>
          )}
          <div className="acts">
            <button type="button" className="btn" onClick={close}>Xong</button>
          </div>
        </>
      )}
    </div>
  )
}
