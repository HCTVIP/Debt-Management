import ExcelJS from 'exceljs'

/** Giới hạn import hàng hóa. */
export const IMPORT_MAX_ROWS = 1000
export const IMPORT_MAX_FILE = 2 * 1024 * 1024 // 2 MB (file gửi lên dạng base64 nên body JSON tối đa ~3 MB)
export const BATCH_SIZE = 100
const MAX_NUM = 999_999_999_999.99 // numeric(14,2)
const MAX_NAME = 200
const MAX_UNIT = 30

/** Cột của file mẫu. `aliases` là các tên cột khác cũng được nhận (đã bỏ dấu, chữ thường). */
export const COLUMNS = [
  { key: 'name', label: 'Tên hàng', required: true, aliases: ['ten hang', 'ten hang hoa', 'ten', 'name'], width: 32 },
  { key: 'unit', label: 'Đơn vị', aliases: ['don vi', 'dvt', 'unit'], width: 12 },
  { key: 'cost_price', label: 'Giá vốn', aliases: ['gia von', 'gia nhap', 'cost price', 'cost'], width: 14 },
  { key: 'sale_price', label: 'Giá bán', aliases: ['gia ban', 'sale price', 'price'], width: 14 },
  { key: 'stock', label: 'Tồn kho', aliases: ['ton kho', 'ton', 'so luong', 'stock'], width: 12 },
  { key: 'min_stock', label: 'Cảnh báo khi tồn ≤', aliases: ['canh bao khi ton', 'canh bao', 'ton toi thieu', 'min stock'], width: 20 }
]
const NUMBER_KEYS = ['cost_price', 'sale_price', 'stock', 'min_stock']

/** Bỏ dấu, chữ thường, chỉ giữ chữ + số + khoảng trắng đơn: để so tên cột / tên hàng không phụ thuộc cách gõ. */
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Giá trị ô ExcelJS (chuỗi, số, công thức, rich text, liên kết...) -> số hoặc chuỗi thuần. */
export const cellValue = (v) => {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellValue(v.result) // công thức
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('')
    if ('text' in v) return cellValue(v.text) // liên kết
    if ('error' in v) return ''
    return ''
  }
  if (v instanceof Date) return v.toISOString() // ngày: không phải số / tên hợp lệ, để bước kiểm tra báo lỗi
  return typeof v === 'number' ? v : String(v)
}

/** Đọc file .xlsx (Buffer) -> { rows: [{ line, cells: {key: value} }], error }. `line` là số dòng thật trong Excel. */
export async function readWorkbook(buffer, { columns = COLUMNS, maxRows = IMPORT_MAX_ROWS, noun = 'hàng hóa' } = {}) {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer)
  } catch {
    throw new Error('Không đọc được file. Hãy chọn file Excel .xlsx (không phải .xls hoặc .csv)')
  }
  const ws = wb.worksheets[0]
  if (!ws) throw new Error('File Excel không có sheet nào')
  if (ws.rowCount > maxRows + 50) throw new Error(`File quá nhiều dòng (tối đa ${maxRows} dòng ${noun} mỗi lần)`)

  // Dòng tiêu đề: dòng đầu tiên (trong 10 dòng đầu) có đủ các cột bắt buộc
  const byAlias = new Map()
  for (const c of columns) for (const a of [fold(c.label), ...c.aliases]) byAlias.set(a, c.key)
  const required = columns.filter((c) => c.required)
  let headRow = 0
  let colOf = {}
  for (let r = 1; r <= Math.min(ws.rowCount, 10) && !headRow; r++) {
    const map = {}
    ws.getRow(r).eachCell((cell, col) => {
      const key = byAlias.get(fold(cellValue(cell.value)))
      if (key && !(key in map)) map[key] = col
    })
    if (required.every((c) => c.key in map)) {
      headRow = r
      colOf = map
    }
  }
  if (!headRow) throw new Error(`Không tìm thấy cột ${required.map((c) => `"${c.label}"`).join(', ')} ở dòng tiêu đề. Hãy dùng file Excel mẫu`)

  const rows = []
  for (let r = headRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const cells = {}
    let any = false
    for (const [key, col] of Object.entries(colOf)) {
      const v = cellValue(row.getCell(col).value)
      cells[key] = v
      if (String(v).trim() !== '') any = true
    }
    if (any) rows.push({ line: r, cells }) // bỏ qua dòng trống hoàn toàn
  }
  if (!rows.length) throw new Error('File không có dòng dữ liệu nào')
  if (rows.length > maxRows) throw new Error(`File có ${rows.length} dòng, tối đa ${maxRows} dòng ${noun} mỗi lần`)
  return { rows, columns: Object.keys(colOf) }
}

/** Ô số: số thật, hoặc chuỗi chỉ gồm chữ số (có thể có dấu chấm thập phân). Rỗng -> undefined. */
const toNumber = (v) => {
  if (typeof v === 'number') return v
  const s = String(v).trim()
  if (s === '') return undefined
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN
}

/**
 * Kiểm tra từng dòng. Không ghi gì, chỉ phân loại.
 * `existing`: tên hàng đã có trong hệ thống. Trả { valid: [{ line, ...fields }], errors: [{ line, name, reason }] }.
 */
export function validateRows(rows, existing = []) {
  const seen = new Map() // tên đã gặp trong file -> số dòng
  const have = new Set(existing.map(fold))
  const valid = []
  const errors = []
  for (const { line, cells } of rows) {
    const name = String(cells.name ?? '').trim().replace(/\s+/g, ' ')
    const problems = []
    if (!name) problems.push('Thiếu tên hàng')
    else if (name.length > MAX_NAME) problems.push(`Tên hàng dài quá ${MAX_NAME} ký tự`)
    const unit = String(cells.unit ?? '').trim() || 'cái'
    if (unit.length > MAX_UNIT) problems.push(`Đơn vị dài quá ${MAX_UNIT} ký tự`)
    const out = { name, unit }
    const labelOf = (k) => COLUMNS.find((c) => c.key === k).label
    for (const k of NUMBER_KEYS) {
      const n = toNumber(cells[k] ?? '')
      if (n === undefined) out[k] = 0
      else if (!Number.isFinite(n)) problems.push(`"${labelOf(k)}" không phải số`)
      else if (n < 0) problems.push(`"${labelOf(k)}" không được âm`)
      else if (n > MAX_NUM) problems.push(`"${labelOf(k)}" quá lớn`)
      else out[k] = Math.round(n * 100) / 100
    }
    if (name) {
      const key = fold(name)
      if (key && have.has(key)) problems.push('Tên hàng đã có trong hệ thống')
      else if (seen.has(key)) problems.push(`Trùng tên với dòng ${seen.get(key)} trong file`)
    }
    if (problems.length) {
      errors.push({ line, name, reason: problems.join('; ') })
      continue
    }
    seen.set(fold(name), line)
    valid.push({ line, ...out })
  }
  return { valid, errors }
}

/**
 * Ghi theo lô. Lô nào lỗi thì thử lại từng dòng để một dòng hỏng không làm hỏng dòng khác.
 * Trả { saved: số dòng đã ghi, failed: [{ line, name, reason }] }.
 */
export async function insertProducts(db, valid, size = BATCH_SIZE) {
  let saved = 0
  const failed = []
  const payload = ({ line, ...p }) => p
  for (let i = 0; i < valid.length; i += size) {
    const chunk = valid.slice(i, i + size)
    const { error } = await db.from('products').insert(chunk.map(payload))
    if (!error) {
      saved += chunk.length
      continue
    }
    for (const item of chunk) {
      const r = await db.from('products').insert(payload(item))
      if (r.error) failed.push({ line: item.line, name: item.name, reason: 'Không lưu được dòng này' })
      else saved++
    }
  }
  return { saved, failed }
}

/** File Excel mẫu (.xlsx, Buffer): tiêu đề + 3 dòng ví dụ. */
export async function buildTemplate() {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Quản lý công nợ'
  const ws = wb.addWorksheet('Hàng hóa')
  ws.columns = COLUMNS.map((c) => ({ header: c.label, key: c.key, width: c.width }))
  ws.getRow(1).eachCell((cell) => {
    cell.font = { bold: true }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF1C8' } }
  })
  ws.addRow({ name: 'Hoa hồng đỏ', unit: 'bó', cost_price: 120000, sale_price: 180000, stock: 20, min_stock: 5 })
  ws.addRow({ name: 'Hoa cúc trắng', unit: 'bó', cost_price: 60000, sale_price: 95000, stock: 35, min_stock: 10 })
  ws.addRow({ name: 'Giấy gói hoa', unit: 'cuộn', cost_price: 25000, sale_price: 40000, stock: 12, min_stock: 3 })
  const note = wb.addWorksheet('Hướng dẫn')
  note.columns = [{ width: 100 }]
  ;[
    'Điền dữ liệu ở sheet "Hàng hóa", mỗi dòng là một hàng hóa. Không đổi tên cột ở dòng đầu.',
    'Tên hàng: bắt buộc, không trùng với hàng đã có và không trùng trong file.',
    'Đơn vị: không điền thì mặc định là "cái".',
    'Giá vốn, Giá bán, Tồn kho, Cảnh báo khi tồn ≤: là số không âm; để trống thì tính là 0. Không gõ dấu phẩy ngăn cách hàng nghìn.',
    `Tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần. Dòng sai sẽ được bỏ qua và báo lý do, các dòng đúng vẫn được lưu.`
  ].forEach((t) => note.addRow([t]))
  return Buffer.from(await wb.xlsx.writeBuffer())
}
