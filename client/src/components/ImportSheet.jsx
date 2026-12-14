import { useRef, useState } from 'react'
import { api, apiDownload } from '../api'
import { useApp } from '../ctx'
import { money } from '../utils'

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

const Tiles = ({ items }) => (
  <div className="imp-sum">
    {items.map(([value, label, cls]) => (
      <div key={label}><b className={cls || ''}>{value}</b><small>{label}</small></div>
    ))}
  </div>
)

/**
 * Khung nhập dữ liệu từ file Excel dùng chung: chọn file -> xem trước (chưa ghi) -> xác nhận ghi.
 * `path`: '/import/<tên>' (POST nhận { file, confirm }, GET `${path}/template` trả file mẫu).
 * `noun`: 'hàng hóa' | 'đơn hàng'; `hint`: câu hướng dẫn thêm dưới phần mở đầu.
 */
export default function ImportSheet({ close, title, path, noun, hint }) {
  const { run, reload, toast } = useApp()
  const fileRef = useRef()
  const [file, setFile] = useState(null) // { name, b64 }
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [saving, setSaving] = useState(false)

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
      setPreview(await api(path, 'POST', { file: b64 }))
    } catch (err) {
      setFile(null)
      throw err
    } finally {
      input.value = ''
    }
  })
  const confirm = run(async () => {
    if (saving) return // chống bấm 2 lần làm ghi trùng
    setSaving(true)
    try {
      const r = await api(path, 'POST', { file: file.b64, confirm: true })
      setDone(r)
      setPreview(null)
      reload()
      if (!r.errors.length) toast(`Đã nhập ${r.saved} ${noun}`)
    } finally {
      setSaving(false)
    }
  })
  const sample = run(() => apiDownload(path + '/template'))

  return (
    <div>
      <h2>{title}</h2>
      <p className="mut">
        Chọn file Excel (.xlsx) theo mẫu. Hệ thống kiểm tra từng dòng, dòng đúng được lưu, dòng sai bị bỏ qua kèm lý do. {hint}{' '}
        <span className="lnk" onClick={sample}>Tải file Excel mẫu</span>
      </p>
      <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={choose} />
      <button type="button" className="btn sec" onClick={() => fileRef.current.click()}>{file ? 'Chọn file khác' : 'Chọn file .xlsx'}</button>
      {file && <span className="mut imp-file"> {file.name}</span>}

      {preview && (
        <>
          <Tiles items={[[preview.total, 'Tổng số dòng'], [preview.valid, 'Hợp lệ', 'grn'], [preview.errors.length, 'Lỗi (bỏ qua)', preview.errors.length ? 'red' : '']]} />
          {preview.errors.length > 0 && (
            <>
              <h3>Dòng lỗi</h3>
              <ErrorList errors={preview.errors} />
            </>
          )}
          {preview.count > 0 && (
            <div className="mut imp-note">
              Sẽ thêm {preview.count} {noun} mới{preview.amount != null ? `, tổng ${money(preview.amount)}` : ''}, ví dụ: {preview.sample.join(', ')}{preview.count > preview.sample.length ? '...' : ''}
            </div>
          )}
          <div className="acts">
            <button type="button" className="btn sec" onClick={close}>Huỷ</button>
            <button type="button" className="btn" disabled={!preview.count || saving} onClick={confirm}>Nhập {preview.count} {noun}</button>
          </div>
        </>
      )}

      {done && (
        <>
          <Tiles items={[[done.total, 'Tổng số dòng'], [done.saved, `Đã lưu (${noun})`, 'grn'], [done.errors.length, 'Bỏ qua', done.errors.length ? 'red' : '']]} />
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
