import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, apiDownload, getToken, setToken, setUnauthorizedHandler } from './api'
import { Ctx } from './ctx'
import { loadPeriod, periodQS } from './utils'
import Login from './views/Login.jsx'
import Home from './views/Home.jsx'
import Orders from './views/Orders.jsx'
import Debts from './views/Debts.jsx'
import Products from './views/Products.jsx'
import DebugBox from './components/DebugBox.jsx'
import LoadingLayer from './components/LoadingLayer.jsx'
import ConfirmDialog from './components/ConfirmDialog.jsx'
import Sheet from './components/Sheet.jsx'
import OrderImport from './components/OrderImport.jsx'
import ProductImport from './components/ProductImport.jsx'
import { IconDownload, IconLogout, IconUpload } from './components/icons.jsx'
import Customers from './views/Customers.jsx'
import Shipments from './views/Shipments.jsx'

const TABS = [
  ['home', '📊', 'Tổng quan', Home],
  ['orders', '🧾', 'Đơn hàng', Orders],
  ['shipping', '🚚', 'Vận chuyển', Shipments],
  ['debts', '💰', 'Công nợ', Debts],
  ['products', '📦', 'Hàng hóa', Products],
  ['customers', '👥', 'Khách hàng', Customers]
]

// Tab có nút Import Excel trên thanh trên cùng
const IMPORTS = {
  orders: { label: 'Import đơn hàng từ Excel', render: (close) => <OrderImport close={close} /> },
  products: { label: 'Import hàng hóa từ Excel', render: (close) => <ProductImport close={close} /> }
}

// Mở địa chỉ có ?debug=1 để hiện hộp chẩn đoán kích thước màn hình
const DEBUG = new URLSearchParams(window.location.search).get('debug') === '1'

/**
 * Đưa bố cục về trạng thái không có bàn phím: bỏ biến vùng nhìn thấy, bỏ class kb và cuộn trang về 0.
 * Cần sau khi đăng nhập bằng trình quản lý mật khẩu của điện thoại: iPhone tự cuộn trang để lộ ô mật khẩu,
 * rồi ô đó biến mất cùng màn đăng nhập mà không có sự kiện rời ô, làm trang bị lệch (mất header, chạm tab không ăn).
 */
export function resetViewport() {
  const el = document.documentElement
  el.classList.remove('kb')
  el.style.removeProperty('--vvh')
  el.style.removeProperty('--vvt')
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
  if (document.scrollingElement && document.scrollingElement.scrollTop) document.scrollingElement.scrollTop = 0
  if (document.body.scrollTop) document.body.scrollTop = 0
}

export default function App() {
  const [authed, setAuthed] = useState(!!getToken())
  const [tab, setTab] = useState('home')
  const [period, setPeriodState] = useState(loadPeriod)
  const [ord, setOrd] = useState({ partner: '', q: '' })
  const [rev, setRev] = useState(0)
  const [sheets, setSheets] = useState([])
  const [toastMsg, setToastMsg] = useState('')
  const sid = useRef(0)
  const toastTimer = useRef()

  const logout = useCallback(() => {
    setToken(null)
    setAuthed(false)
    setSheets([])
    setTimeout(resetViewport, 50)
  }, [])
  useEffect(() => setUnauthorizedHandler(logout), [logout])
  // Xuất Excel công nợ theo bộ lọc đang áp dụng ở Tổng quan (mỗi khách hàng một sheet)
  const exportExcel = async () => {
    try {
      await apiDownload('/export/excel?' + periodQS(period))
      toast('Đã xuất file Excel')
    } catch (e) {
      toast(e.message)
    }
  }
  // Chỉ nút đăng xuất cần xác nhận; hết phiên (401) thì đăng xuất ngay
  // Hộp xác nhận dùng chung: ask('Nội dung', { title, ok, danger }) trả về Promise<boolean>
  const [dlg, setDlg] = useState(null)
  const ask = useCallback((message, opts = {}) => new Promise((res) => setDlg({ message, ...opts, res })), [])
  const answer = useCallback((v) => setDlg((d) => (d?.res(v), null)), [])
  const askLogout = async () => {
    if (await ask('Bạn có chắc muốn đăng xuất?', { title: 'Đăng xuất', ok: 'Đăng xuất' })) logout()
  }

  // Bàn phím ảo: theo dõi vùng nhìn thấy thật (visualViewport) để biểu mẫu / sheet không bị bàn phím che
  useEffect(() => {
    const vv = window.visualViewport
    const root = document.documentElement.style
    const isField = (t) => t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)
    // Chỉ cuộn khi ô đang nhập bị che / ra ngoài vùng nhìn thấy (tránh giật khi giữ phím xoá)
    const center = (t) => {
      const top = vv ? vv.offsetTop : 0
      const h = vv ? vv.height : window.innerHeight
      const r = t.getBoundingClientRect()
      if (r.top - top < 8 || r.bottom - top > h - 8) t.scrollIntoView({ block: 'center' })
    }
    // Chỉ thu nhỏ bố cục theo vùng nhìn thấy khi BÀN PHÍM đang mở (có ô nhập đang chọn và vùng nhìn thấy thấp hơn cửa sổ rõ rệt).
    // Không thì bỏ biến để bố cục dùng 100% như bình thường: trước đây biến có thể kẹt ở giá trị nhỏ trên iPhone và cắt cụt màn hình.
    const sync = () => {
      const field = isField(document.activeElement)
      const keyboard = field && vv && vv.height < window.innerHeight - 80
      document.documentElement.classList.toggle('kb', !!keyboard)
      if (keyboard) {
        root.setProperty('--vvh', vv.height + 'px')
        root.setProperty('--vvt', vv.offsetTop + 'px')
        // Bàn phím vừa mở / đóng khi đang nhập: đưa ô đang nhập vào giữa vùng nhìn thấy
        setTimeout(() => center(document.activeElement), 50)
      } else {
        resetViewport()
      }
    }
    sync()
    vv?.addEventListener('resize', sync)
    vv?.addEventListener('scroll', sync)
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    window.addEventListener('pageshow', sync)
    document.addEventListener('visibilitychange', sync)
    // Rời ô nhập (bàn phím đóng): đặt lại bố cục sau khi trình duyệt cập nhật kích thước
    const onBlur = () => setTimeout(sync, 250)
    document.addEventListener('focusout', onBlur)
    // Khi bấm vào ô nhập, cuộn ô đó vào giữa vùng nhìn thấy (sau khi bàn phím mở)
    const onFocus = (e) => {
      if (isField(e.target)) setTimeout(() => center(e.target), 350)
    }
    document.addEventListener('focusin', onFocus)
    return () => {
      vv?.removeEventListener('resize', sync)
      vv?.removeEventListener('scroll', sync)
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      window.removeEventListener('pageshow', sync)
      document.removeEventListener('visibilitychange', sync)
      document.removeEventListener('focusout', onBlur)
      document.removeEventListener('focusin', onFocus)
    }
  }, [])

  const toast = useCallback((m) => {
    setToastMsg(m)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(''), 2500)
  }, [])

  const ctx = useMemo(
    () => ({
      rev,
      period,
      ord,
      setOrd: (p) => setOrd((o) => ({ ...o, ...p })),
      setPeriod: (p) => {
        setPeriodState(p)
      },
      reload: () => setRev((r) => r + 1),
      toast,
      ask,
      goTab: setTab,
      /** Mở một sheet; `render(close)` trả về nội dung. */
      openSheet: (render) => {
        const id = ++sid.current
        const close = () => setSheets((s) => s.filter((x) => x.id !== id))
        setSheets((s) => [...s, { id, node: render(close), close }])
        return close
      },
      /** Chạy hàm async, báo lỗi bằng toast. */
      run: (fn) => async (...a) => {
        try {
          await fn(...a)
        } catch (e) {
          toast(e.message)
        }
      }
    }),
    [rev, period, ord, toast, ask]
  )

  if (!authed) {
    return (
      <Ctx.Provider value={ctx}>
        <Login
          onDone={() => {
            setAuthed(true)
            // sau khi trình duyệt đóng bàn phím / thanh gợi ý mật khẩu: đưa trang về đúng vị trí (2 lần vì bàn phím đóng có độ trễ)
            setTimeout(resetViewport, 50)
            setTimeout(resetViewport, 600)
          }}
        />
        <LoadingLayer />
        {DEBUG && <DebugBox />}
        {toastMsg && <div className="toast">{toastMsg}</div>}
      </Ctx.Provider>
    )
  }
  const [, , title, View] = TABS.find((t) => t[0] === tab)
  return (
    <Ctx.Provider value={ctx}>
      {/* Header và thanh tab cố định; chỉ vùng <main> cuộn */}
      <div className="app">
        <header className="top">
          <img className="brandimg" src="/logo-longtho.png" alt="Long Thọ" width="30" height="30" />
          {/* Không hiện tên tab trên header; vẫn giữ tiêu đề ẩn cho trình đọc màn hình */}
          <h1 className="sr-only">{title}</h1>
          <span className="hspacer" />
          {tab === 'home' && (
            <button className="hexport" onClick={exportExcel} aria-label="Xuất Excel theo bộ lọc" title="Xuất Excel theo bộ lọc">
              <IconDownload />
              Xuất Excel
            </button>
          )}
          {IMPORTS[tab] && (
            <button className="hexport" onClick={() => ctx.openSheet(IMPORTS[tab].render)} aria-label={IMPORTS[tab].label} title={IMPORTS[tab].label}>
              <IconUpload />
              Import Excel
            </button>
          )}
          <button className="iconbtn" onClick={askLogout} aria-label="Đăng xuất" title="Đăng xuất">
            <IconLogout />
          </button>
        </header>
        <main>
          <View key={tab} />
        </main>
        <nav className="tabs">
          {TABS.map(([k, icon, label]) => (
            <button
              key={k}
              className={k === tab ? 'on' : ''}
              aria-current={k === tab ? 'page' : undefined}
              onClick={() => {
                // Bấm lại tab đang mở: cuộn lên đầu danh sách (giống Facebook)
                if (k === tab) document.querySelector('.plist')?.scrollTo({ top: 0, behavior: 'smooth' })
                else setTab(k)
              }}
            >
              <span className="emo">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
      </div>
      {sheets.map((s) => (
        <Sheet key={s.id} onClose={s.close}>{s.node}</Sheet>
      ))}
      {dlg && <ConfirmDialog {...dlg} onResult={answer} />}
      <LoadingLayer />
      {DEBUG && <DebugBox />}
      {toastMsg && <div className="toast">{toastMsg}</div>}
    </Ctx.Provider>
  )
}

export { api }
