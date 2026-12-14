import ExcelJS from 'exceljs'
import { fold } from './productImport.js'

/** Giới hạn import đơn hàng: mỗi đơn là 1 lệnh ghi riêng nên giữ số đơn vừa phải để không quá thời gian chờ. */
export const ORDER_MAX_ROWS = 300
export const ORDER_MAX_ORDERS = 100
const MAX_NUM = 999_999_999_999.99 // numeric(14,2)

/** Mỗi dòng Excel = 1 mặt hàng của 1 đơn. Các dòng cùng "Mã đơn" gộp thành 1 đơn (đây là mã để gom dòng, không phải mã đơn của hệ thống). */
export const ORDER_COLUMNS = [
  { key: 'code', label: 'Mã đơn', aliases: ['ma don', 'so don', 'don', 'order'], width: 12 },
  { key: 'date', label: 'Ngày', aliases: ['ngay', 'ngay ban', 'ngay dat', 'date'], width: 14 },
  { key: 'customer', label: 'Khách hàng', required: true, aliases: ['khach hang', 'ten khach', 'khach', 'customer'], width: 26 },
  { key: 'product', label: 'Mặt hàng', required: true, aliases: ['mat hang', 'ten hang', 'hang hoa', 'san pham', 'product'], width: 28 },
  { key: 'qty', label: 'Số lượng', required: true, aliases: ['so luong', 'sl', 'qty'], width: 11 },
  { key: 'price', label: 'Đơn giá', aliases: ['don gia', 'gia', 'gia ban', 'price'], width: 14 },
  { key: 'paid', label: 'Đã thanh toán', aliases: ['da thanh toan', 'thanh toan', 'da tra', 'paid'], width: 16 },
  { key: 'note', label: 'Ghi chú', aliases: ['ghi chu', 'note'], width: 24 }
]
const labelOf = (k) => ORDER_COLUMNS.find((c) => c.key === k).label

const toNumber = (v) => {
  if (typeof v === 'number') return v
  const s = String(v ?? '').trim()
  if (s === '') return undefined
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}

/** Ngày từ ô Excel -> 'YYYY-MM-DD'. Trống -> null. Không hợp lệ -> false. */
export const parseDate = (v) => {
  let y, m, d
  if (typeof v === 'number') {
    if (!(v >= 20000 && v <= 80000)) return false // số thứ tự ngày của Excel (khoảng năm 1955-2118)
    const t = new Date(Math.round((v - 25569) * 864e5))
    ;[y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]
  } else {
    const s = String(v ?? '').trim()
    if (!s) return null
    let r = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s)
    if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]
    else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3])]
    else return false
  }
  const t = new Date(Date.UTC(y, m - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 2000 || y > 2100) return false
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

const indexByName = (list) => {
  const m = new Map()
  for (const x of list) {
    const k = fold(x.name)
    if (k) m.set(k, [...(m.get(k) || []), x])
  }
  return m
}
const text = (v) => String(v ?? '').trim()

/**
 * Kiểm tra từng dòng rồi gom thành đơn. Không ghi gì.
 * `customers` / `products`: danh sách hiện có { id, name, sale_price? } (khách hàng chỉ gồm đối tác loại customer).
 * Đơn có bất kỳ dòng lỗi nào thì bỏ cả đơn (không nhập đơn thiếu hàng).
 * Trả { orders, errors: [{ line, name, reason }], validRows }.
 */
export function validateOrders(rows, { customers = [], products = [] } = {}) {
  const cust = indexByName(customers)
  const prod = indexByName(products)
  const groups = new Map() // khoá đơn -> { rows: [...] }
  const probs = new Map() // line -> [lý do]
  const addProb = (line, msg) => probs.set(line, [...(probs.get(line) || []), msg])

  for (const { line, cells } of rows) {
    const code = text(cells.code)
    const key = code ? fold(code) || code : `#${line}`
    if (!groups.has(key)) groups.set(key, { code, rows: [] })

    const row = { line, code, cells }
    // Khách hàng
    const cName = text(cells.customer)
    if (cName) {
      const hit = cust.get(fold(cName)) || []
      if (!hit.length) addProb(line, `Không tìm thấy khách hàng "${cName}"`)
      else if (hit.length > 1) addProb(line, `Có nhiều khách hàng trùng tên "${cName}"`)
      else row.partner = hit[0]
    }
    // Mặt hàng
    const pName = text(cells.product)
    if (!pName) addProb(line, 'Thiếu mặt hàng')
    else {
      const hit = prod.get(fold(pName)) || []
      if (!hit.length) addProb(line, `Không tìm thấy mặt hàng "${pName}"`)
      else if (hit.length > 1) addProb(line, `Có nhiều mặt hàng trùng tên "${pName}"`)
      else row.product = hit[0]
    }
    // Số lượng, đơn giá
    const qty = toNumber(cells.qty)
    if (qty === undefined) addProb(line, 'Thiếu số lượng')
    else if (!Number.isFinite(qty)) addProb(line, '"Số lượng" không phải số')
    else if (!(qty > 0)) addProb(line, '"Số lượng" phải lớn hơn 0')
    else if (qty > MAX_NUM) addProb(line, '"Số lượng" quá lớn')
    else row.qty = Math.round(qty * 100) / 100
    const price = toNumber(cells.price)
    if (price === undefined) row.price = undefined // trống: lấy giá bán của hàng hóa
    else if (!Number.isFinite(price)) addProb(line, '"Đơn giá" không phải số')
    else if (price < 0) addProb(line, '"Đơn giá" không được âm')
    else if (price > MAX_NUM) addProb(line, '"Đơn giá" quá lớn')
    else row.price = Math.round(price * 100) / 100
    // Ngày, đã thanh toán, ghi chú (thuộc cả đơn)
    const date = parseDate(cells.date)
    if (date === false) addProb(line, '"Ngày" không hợp lệ (dùng dd/mm/yyyy)')
    else row.date = date
    const paid = toNumber(cells.paid)
    if (paid === undefined) row.paid = undefined
    else if (!Number.isFinite(paid)) addProb(line, '"Đã thanh toán" không phải số')
    else if (paid < 0) addProb(line, '"Đã thanh toán" không được âm')
    else if (paid > MAX_NUM) addProb(line, '"Đã thanh toán" quá lớn')
    else row.paid = Math.round(paid * 100) / 100
    const note = text(cells.note)
    if (note.length > 500) addProb(line, 'Ghi chú dài quá 500 ký tự')
    else row.note = note
    groups.get(key).rows.push(row)
  }

  const orders = []
  const errors = []
  const nameOf = (g, r) => (g.code ? `Đơn ${g.code}` : text(r.cells.customer) || text(r.cells.product))
  for (const g of groups.values()) {
    // Thông tin chung của đơn lấy ở dòng đầu có giá trị; dòng sau ghi giá trị khác thì báo lỗi
    const head = {}
    for (const r of g.rows) {
      const vals = { partner: r.partner?.id, date: r.date || undefined, paid: r.paid, note: r.note || undefined }
      for (const [f, v] of Object.entries(vals)) {
        if (v === undefined) continue
        if (head[f] === undefined) head[f] = v
        else if (head[f] !== v) addProb(r.line, `${{ partner: 'Khách hàng', date: 'Ngày', paid: 'Đã thanh toán', note: 'Ghi chú' }[f]} khác với dòng đầu của đơn`)
      }
    }
    if (!head.partner && !g.rows.some((r) => text(r.cells.customer))) addProb(g.rows[0].line, `Thiếu ${labelOf('customer').toLowerCase()}`)

    const items = g.rows.map((r) => ({ product_id: r.product?.id, name: r.product?.name, qty: r.qty, price: r.price ?? (r.product ? Number(r.product.sale_price) || 0 : undefined) }))
    const total = items.reduce((s, i) => s + (i.qty || 0) * (i.price || 0), 0)
    if (head.paid !== undefined && head.paid > total + 0.005) addProb(g.rows[0].line, 'Số tiền đã thanh toán vượt tổng đơn')

    const bad = g.rows.find((r) => probs.has(r.line))
    if (bad) {
      for (const r of g.rows) {
        errors.push({ line: r.line, name: nameOf(g, r), reason: probs.has(r.line) ? probs.get(r.line).join('; ') : `Bỏ qua cả đơn vì dòng ${bad.line} bị lỗi` })
      }
      continue
    }
    orders.push({ line: g.rows[0].line, lines: g.rows.map((r) => r.line), code: g.code, partner_id: head.partner, partner_name: g.rows.find((r) => r.partner)?.partner.name, order_date: head.date || null, note: head.note || null, paid: head.paid || 0, items, total: Math.round(total * 100) / 100 })
  }
  errors.sort((a, b) => a.line - b.line)
  return { orders, errors, validRows: orders.reduce((s, o) => s + o.items.length, 0) }
}

/**
 * Ghi từng đơn (mỗi đơn là 1 lệnh trong 1 transaction của hàm SQL create_order), lần lượt để tồn kho không bị khoá chéo nhau.
 * Đơn nào lỗi thì ghi lại lý do và đi tiếp. `create(order)` ném lỗi nếu không ghi được.
 */
export async function createOrders(create, orders) {
  let saved = 0
  const failed = []
  for (const o of orders) {
    try {
      await create(o)
      saved++
    } catch (e) {
      // Chỉ chuyển nguyên văn lỗi do hàm SQL chủ động báo (P0001) hoặc lỗi kiểm tra; còn lại báo câu chung
      const clear = !e?.db || e.code === 'P0001'
      failed.push({ line: o.line, name: o.code ? `Đơn ${o.code}` : o.partner_name, reason: clear && e?.message ? e.message : 'Không lưu được đơn này' })
    }
  }
  return { saved, failed }
}

/** File Excel mẫu cho đơn hàng. `sample` = { customer, products } lấy từ dữ liệu thật để các dòng ví dụ hợp lệ. */
export async function buildOrderTemplate({ customers = [], products = [] } = {}) {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Quản lý công nợ'
  const ws = wb.addWorksheet('Đơn hàng')
  ws.columns = ORDER_COLUMNS.map((c) => ({ header: c.label, key: c.key, width: c.width }))
  ws.getRow(1).eachCell((cell) => {
    cell.font = { bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF1C8' } }
  })
  const c1 = customers[0]?.name || 'Tên khách hàng'
  const c2 = customers[1]?.name || c1
  const p = (i) => products[i]?.name || `Tên hàng ${i + 1}`
  // Ví dụ trả trước khoảng một nửa đơn A1 (luôn không vượt tổng đơn)
  const price0 = Number(products[0]?.sale_price) || 0
  const a1Total = 2 * price0 + 5 * (Number(products[1]?.sale_price) || 0)
  ws.addRow({ code: 'A1', date: '14/12/2026', customer: c1, product: p(0), qty: 2, price: price0, paid: Math.floor(a1Total / 2), note: 'Giao buổi sáng' })
  ws.addRow({ code: 'A1', product: p(1), qty: 5 })
  ws.addRow({ code: 'A2', date: '14/12/2026', customer: c2, product: p(0), qty: 1 })
  const note = wb.addWorksheet('Hướng dẫn')
  note.columns = [{ width: 110 }]
  ;[
    'Mỗi dòng là 1 mặt hàng của 1 đơn. Các dòng có cùng "Mã đơn" sẽ gộp thành 1 đơn (ví dụ A1 ở trên có 2 mặt hàng). Mã đơn chỉ để gom dòng, hệ thống tự đặt mã đơn thật.',
    'Không điền "Mã đơn" thì mỗi dòng là 1 đơn riêng.',
    'Khách hàng và Mặt hàng: gõ đúng tên đã có trong hệ thống (xem sheet "Danh mục"). Không phân biệt hoa thường. Tên không có trong hệ thống thì dòng bị báo lỗi.',
    'Ngày: dd/mm/yyyy. Để trống thì lấy ngày hôm nay.',
    'Đơn giá: để trống thì lấy giá bán hiện tại của hàng hóa. Số lượng phải lớn hơn 0.',
    'Khách hàng, Ngày, Đã thanh toán, Ghi chú: là thông tin của cả đơn, chỉ cần điền ở dòng đầu của đơn. Đã thanh toán không được vượt tổng đơn.',
    `Tối đa ${ORDER_MAX_ORDERS} đơn và ${ORDER_MAX_ROWS} dòng mỗi lần. Một đơn có dòng lỗi thì bỏ cả đơn đó, các đơn đúng vẫn được lưu.`,
    'Import lại cùng một file sẽ tạo đơn mới lần nữa (trừ kho thêm lần nữa), nên chỉ import mỗi file một lần.'
  ].forEach((t) => note.addRow([t]))
  const cat = wb.addWorksheet('Danh mục')
  cat.columns = [{ header: 'Khách hàng', width: 32 }, { header: 'Mặt hàng', width: 32 }]
  cat.getRow(1).font = { bold: true }
  const n = Math.max(customers.length, products.length)
  for (let i = 0; i < n; i++) cat.addRow([customers[i]?.name ?? null, products[i]?.name ?? null])
  return Buffer.from(await wb.xlsx.writeBuffer())
}
