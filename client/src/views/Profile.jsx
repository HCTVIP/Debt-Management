import { Page } from '../components/Bits.jsx'
import { IconLogout } from '../components/icons.jsx'
import { useApp } from '../ctx'
import { getToken } from '../api'

/** Đọc tên đăng nhập và hạn phiên từ token (chỉ để hiển thị; máy chủ vẫn tự kiểm tra token). */
function readSession() {
  try {
    const p = getToken().split('.')[0].replace(/-/g, '+').replace(/_/g, '/')
    const j = JSON.parse(decodeURIComponent(escape(atob(p))))
    return { user: typeof j.u === 'string' ? j.u : '', exp: Number(j.exp) || 0 }
  } catch {
    return { user: '', exp: 0 }
  }
}

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleDateString('vi-VN') : '---')

/** Thông tin cá nhân: tài khoản đang đăng nhập và nút đăng xuất. */
export default function Profile() {
  const { logout } = useApp()
  const { user, exp } = readSession()
  return (
    <Page>
      <div className="card prof">
        <div className="prof-av" aria-hidden="true">{(user || '?').slice(0, 1).toUpperCase()}</div>
        <div className="prof-name">{user || '---'}</div>
        <div className="mut">Long Thọ · Quản lý công nợ</div>
      </div>
      <div className="card">
        <h3 className="ctitle">Thông tin tài khoản</h3>
        <div className="row"><span className="mut">Tên đăng nhập</span><b>{user || '---'}</b></div>
        <div className="row"><span className="mut">Phiên đăng nhập hết hạn</span><b>{fmtDate(exp)}</b></div>
      </div>
      <button type="button" className="btn dan prof-out" onClick={logout}>
        <IconLogout /> Đăng xuất
      </button>
    </Page>
  )
}
