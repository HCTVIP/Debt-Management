import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import { buildTemplate, cellValue, fold, IMPORT_MAX_ROWS, insertProducts, readWorkbook, validateRows } from '../lib/productImport.js'
import { newDb } from '../testkit/db.mjs'

const HEAD = ['Tên hàng', 'Đơn vị', 'Giá vốn', 'Giá bán', 'Tồn kho', 'Cảnh báo khi tồn ≤']
const xlsx = async (rows, head = HEAD) => {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('S')
  if (head) ws.addRow(head)
  rows.forEach((r) => ws.addRow(r))
  return Buffer.from(await wb.xlsx.writeBuffer())
}
const cells = (name, extra = {}) => ({ line: 2, cells: { name, ...extra } })

// Adapter tối thiểu: giả lập db.from('products').insert(...) bằng Postgres thật (PGlite)
const adapter = (pg, log = []) => ({
  from: () => ({
    insert: async (rows) => {
      const list = Array.isArray(rows) ? rows : [rows]
      log.push(list.length)
      try {
        await pg.query('begin')
        for (const r of list) {
          await pg.query('insert into products(name, unit, cost_price, sale_price, stock, min_stock) values ($1,$2,$3,$4,$5,$6)', [r.name, r.unit, r.cost_price, r.sale_price, r.stock, r.min_stock])
        }
        await pg.query('commit')
        return { error: null }
      } catch (e) {
        await pg.query('rollback')
        return { error: e }
      }
    }
  })
})

describe('đọc file Excel', () => {
  it('đọc đúng dòng, số dòng thật và bỏ dòng trống', async () => {
    const buf = await xlsx([['Hoa hồng', 'bó', 100, 150, 5, 1], [], ['Hoa cúc', 'bó', 50, 80, 3, 1]])
    const { rows } = await readWorkbook(buf)
    assert.deepEqual(rows.map((r) => r.line), [2, 4])
    assert.equal(rows[0].cells.name, 'Hoa hồng')
    assert.equal(rows[0].cells.sale_price, 150)
  })

  it('nhận tên cột không dấu / đảo thứ tự cột', async () => {
    const buf = await xlsx([[200, 'Lan']], ['gia ban', 'TEN HANG'])
    const { rows } = await readWorkbook(buf)
    assert.deepEqual(rows[0].cells, { sale_price: 200, name: 'Lan' })
  })

  it('báo lỗi khi thiếu cột Tên hàng, file rỗng, file không phải xlsx', async () => {
    await assert.rejects(readWorkbook(await xlsx([['a']], ['Cột lạ'])), /Tên hàng/)
    await assert.rejects(readWorkbook(await xlsx([])), /không có dòng dữ liệu/)
    await assert.rejects(readWorkbook(Buffer.from('không phải excel')), /Không đọc được file/)
  })

  it('từ chối file quá nhiều dòng', async () => {
    const rows = Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => [`H${i}`])
    await assert.rejects(readWorkbook(await xlsx(rows)), /tối đa/)
  })

  it('ô công thức / rich text / ngày', () => {
    assert.equal(cellValue({ formula: 'A1', result: 12 }), 12)
    assert.equal(cellValue({ richText: [{ text: 'Hoa ' }, { text: 'đỏ' }] }), 'Hoa đỏ')
    assert.equal(cellValue(null), '')
    assert.match(String(cellValue(new Date('2025-01-01'))), /2025/)
  })

  it('file mẫu tự đọc lại được và cả 3 dòng ví dụ đều hợp lệ', async () => {
    const { rows } = await readWorkbook(await buildTemplate())
    const r = validateRows(rows)
    assert.equal(rows.length, 3)
    assert.equal(r.errors.length, 0)
  })
})

describe('kiểm tra từng dòng', () => {
  it('dòng đúng: mặc định đơn vị "cái", số trống = 0, làm tròn 2 số lẻ', () => {
    const { valid, errors } = validateRows([cells('  Hoa   đỏ ', { cost_price: 1.236, sale_price: '12.5' })])
    assert.equal(errors.length, 0)
    assert.deepEqual(valid[0], { line: 2, name: 'Hoa đỏ', unit: 'cái', cost_price: 1.24, sale_price: 12.5, stock: 0, min_stock: 0 })
  })

  it('báo từng lỗi kèm lý do', () => {
    const { valid, errors } = validateRows([
      { line: 2, cells: { name: '' , sale_price: 5 } },
      { line: 3, cells: { name: 'A', sale_price: 'abc' } },
      { line: 4, cells: { name: 'B', stock: -1 } },
      { line: 5, cells: { name: 'C', cost_price: 1e15 } },
      { line: 6, cells: { name: 'D', stock: '1,5' } },
      { line: 7, cells: { name: 'x'.repeat(201) } },
      { line: 8, cells: { name: 'E', unit: 'y'.repeat(31) } },
      { line: 9, cells: { name: 'OK' } }
    ])
    assert.equal(valid.length, 1)
    assert.deepEqual(errors.map((e) => e.line), [2, 3, 4, 5, 6, 7, 8])
    assert.match(errors[0].reason, /Thiếu tên/)
    assert.match(errors[1].reason, /Giá bán.*không phải số/)
    assert.match(errors[2].reason, /Tồn kho.*âm/)
    assert.match(errors[3].reason, /Giá vốn.*quá lớn/)
    assert.match(errors[4].reason, /không phải số/)
  })

  it('gom nhiều lỗi của một dòng', () => {
    const { errors } = validateRows([cells('A', { cost_price: -1, stock: 'x' })])
    assert.match(errors[0].reason, /Giá vốn.*; .*Tồn kho/)
  })

  it('trùng tên trong file (không phân biệt hoa thường / dấu cách) và trùng hàng đã có', () => {
    const { valid, errors } = validateRows(
      [{ line: 2, cells: { name: 'Hoa Hồng' } }, { line: 3, cells: { name: ' hoa  hồng ' } }, { line: 4, cells: { name: 'Hoa Lan' } }, { line: 5, cells: { name: 'Hoa mới' } }],
      ['hoa lan']
    )
    assert.deepEqual(valid.map((v) => v.line), [2, 5])
    assert.match(errors.find((e) => e.line === 3).reason, /Trùng tên với dòng 2/)
    assert.match(errors.find((e) => e.line === 4).reason, /đã có trong hệ thống/)
  })

  it('dòng lỗi không làm mất tên đã gặp của dòng đúng', () => {
    const { errors } = validateRows([{ line: 2, cells: { name: 'A', stock: -1 } }, { line: 3, cells: { name: 'A' } }])
    assert.equal(errors.length, 1) // dòng 2 lỗi nên không chiếm tên "A"; dòng 3 hợp lệ
  })

  it('fold bỏ dấu và đ', () => assert.equal(fold('  Đường  Hoa-Đỏ '), 'duong hoa do'))
})

describe('ghi vào database', () => {
  it('ghi theo lô vào Postgres thật và giữ đúng giá trị', async () => {
    const pg = await newDb()
    const log = []
    const valid = Array.from({ length: 250 }, (_, i) => ({ line: i + 2, name: `H${i}`, unit: 'cái', cost_price: i, sale_price: i * 2, stock: 1, min_stock: 0 }))
    const r = await insertProducts(adapter(pg, log), valid, 100)
    assert.deepEqual(r, { saved: 250, failed: [] })
    assert.deepEqual(log, [100, 100, 50])
    const { rows } = await pg.query("select cost_price::float8 c, sale_price::float8 s from products where name = 'H7'")
    assert.deepEqual(rows[0], { c: 7, s: 14 })
  })

  it('một dòng bị database từ chối không làm hỏng các dòng khác trong lô', async () => {
    const pg = await newDb()
    const ok = (line, name) => ({ line, name, unit: 'cái', cost_price: 1, sale_price: 1, stock: 0, min_stock: 0 })
    const r = await insertProducts(adapter(pg), [ok(2, 'A'), { ...ok(3, 'B'), name: null }, ok(4, 'C')], 100)
    assert.equal(r.saved, 2)
    assert.deepEqual(r.failed.map((f) => f.line), [3])
    const { rows } = await pg.query('select name from products order by name')
    assert.deepEqual(rows.map((x) => x.name), ['A', 'C'])
  })
})
