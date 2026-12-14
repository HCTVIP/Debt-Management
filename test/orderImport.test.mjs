import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import ExcelJS from 'exceljs'
import { buildOrderTemplate, createOrders, ORDER_COLUMNS, parseDate, validateOrders } from '../lib/orderImport.js'
import { readWorkbook } from '../lib/productImport.js'
import { newDb, orderRow, seed, stockOf } from '../testkit/db.mjs'

const customers = [{ id: 'c1', name: 'Khách Lan' }, { id: 'c2', name: 'Khách Mai' }, { id: 'c3', name: 'Trùng' }, { id: 'c4', name: 'trùng' }]
const products = [{ id: 'p1', name: 'Hoa hồng', sale_price: 100 }, { id: 'p2', name: 'Hoa cúc', sale_price: 50 }]
const lists = { customers, products }
const r = (line, cells) => ({ line, cells })

describe('ngày', () => {
  it('nhận dd/mm/yyyy, ISO, số thứ tự Excel; từ chối ngày không có thật', () => {
    assert.equal(parseDate('05/12/2026'), '2026-12-05')
    assert.equal(parseDate('5-1-2026'), '2026-01-05')
    assert.equal(parseDate('2026-12-14T00:00:00.000Z'), '2026-12-14')
    assert.equal(parseDate(46001), '2025-12-10') // 45658 = 01/01/2025, +343 ngày
    assert.equal(parseDate(''), null)
    assert.equal(parseDate(undefined), null)
    for (const bad of ['31/02/2026', '2026/12/05', 'abc', 12, '01/01/1999']) assert.equal(parseDate(bad), false, String(bad))
  })
})

describe('kiểm tra và gom đơn', () => {
  it('gom các dòng cùng Mã đơn, lấy thông tin chung ở dòng đầu, giá trống lấy giá bán', () => {
    const { orders, errors, validRows } = validateOrders(
      [
        r(2, { code: 'A1', date: '14/12/2026', customer: 'khách lan', product: 'HOA HỒNG', qty: 2, paid: 50, note: 'Giao sáng' }),
        r(3, { code: 'A1', product: 'Hoa cúc', qty: 4, price: 25 }),
        r(4, { code: '', customer: 'Khách Mai', product: 'Hoa cúc', qty: 1 })
      ],
      lists
    )
    assert.equal(errors.length, 0)
    assert.equal(validRows, 3)
    assert.equal(orders.length, 2)
    assert.deepEqual(orders[0], {
      line: 2, lines: [2, 3], code: 'A1', partner_id: 'c1', partner_name: 'Khách Lan', order_date: '2026-12-14', note: 'Giao sáng', paid: 50,
      items: [{ product_id: 'p1', name: 'Hoa hồng', qty: 2, price: 100 }, { product_id: 'p2', name: 'Hoa cúc', qty: 4, price: 25 }], total: 300
    })
    assert.equal(orders[1].order_date, null)
    assert.equal(orders[1].total, 50)
  })

  it('đơn có một dòng lỗi thì bỏ cả đơn, đơn khác vẫn nhận', () => {
    const { orders, errors } = validateOrders(
      [
        r(2, { code: 'A', customer: 'Khách Lan', product: 'Hoa hồng', qty: 1 }),
        r(3, { code: 'A', product: 'Hoa lạ', qty: 1 }),
        r(4, { code: 'B', customer: 'Khách Mai', product: 'Hoa cúc', qty: 1 })
      ],
      lists
    )
    assert.deepEqual(orders.map((o) => o.code), ['B'])
    assert.deepEqual(errors.map((e) => e.line), [2, 3])
    assert.match(errors[0].reason, /Bỏ qua cả đơn vì dòng 3/)
    assert.match(errors[1].reason, /Không tìm thấy mặt hàng "Hoa lạ"/)
  })

  it('báo từng loại lỗi', () => {
    const { orders, errors } = validateOrders(
      [
        r(2, { customer: 'Ai đó', product: 'Hoa hồng', qty: 1 }),
        r(3, { customer: 'Trùng', product: 'Hoa hồng', qty: 1 }),
        r(4, { product: 'Hoa hồng', qty: 1 }),
        r(5, { customer: 'Khách Lan', qty: 1 }),
        r(6, { customer: 'Khách Lan', product: 'Hoa hồng' }),
        r(7, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 0 }),
        r(8, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 'x' }),
        r(9, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 1, price: -1 }),
        r(10, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 1, date: '31/02/2026' }),
        r(11, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 1, paid: 101 }),
        r(12, { customer: 'Khách Lan', product: 'Hoa hồng', qty: 1, note: 'x'.repeat(501) })
      ],
      lists
    )
    assert.equal(orders.length, 0)
    const why = Object.fromEntries(errors.map((e) => [e.line, e.reason]))
    assert.match(why[2], /Không tìm thấy khách hàng/)
    assert.match(why[3], /nhiều khách hàng trùng tên/)
    assert.match(why[4], /Thiếu khách hàng/)
    assert.match(why[5], /Thiếu mặt hàng/)
    assert.match(why[6], /Thiếu số lượng/)
    assert.match(why[7], /lớn hơn 0/)
    assert.match(why[8], /không phải số/)
    assert.match(why[9], /Đơn giá.*âm/)
    assert.match(why[10], /Ngày.*không hợp lệ/)
    assert.match(why[11], /vượt tổng đơn/)
    assert.match(why[12], /500 ký tự/)
  })

  it('dòng cùng đơn ghi khách / ngày khác dòng đầu thì báo lỗi', () => {
    const { orders, errors } = validateOrders(
      [r(2, { code: 'A', customer: 'Khách Lan', product: 'Hoa hồng', qty: 1, date: '01/01/2026' }), r(3, { code: 'A', customer: 'Khách Mai', product: 'Hoa cúc', qty: 1, date: '02/01/2026' })],
      lists
    )
    assert.equal(orders.length, 0)
    assert.match(errors.find((e) => e.line === 3).reason, /Khách hàng khác.*; Ngày khác|Khách hàng khác/)
    assert.match(errors.find((e) => e.line === 3).reason, /Ngày khác/)
  })
})

describe('file mẫu', () => {
  it('đọc lại được và các dòng ví dụ hợp lệ khi có dữ liệu thật', async () => {
    const buf = await buildOrderTemplate(lists)
    const { rows } = await readWorkbook(buf, { columns: ORDER_COLUMNS })
    const { orders, errors } = validateOrders(rows, lists)
    assert.deepEqual(errors, [])
    assert.equal(rows.length, 3)
    assert.equal(orders.length, 2)
  })

  it('đọc được file có cột đảo thứ tự và báo thiếu cột bắt buộc', async () => {
    const mk = async (head, row) => {
      const wb = new ExcelJS.Workbook()
      const ws = wb.addWorksheet('S')
      ws.addRow(head)
      ws.addRow(row)
      return Buffer.from(await wb.xlsx.writeBuffer())
    }
    const { rows } = await readWorkbook(await mk(['SL', 'Hàng hóa', 'Khách'], [3, 'Hoa cúc', 'Khách Mai']), { columns: ORDER_COLUMNS })
    assert.deepEqual(rows[0].cells, { qty: 3, product: 'Hoa cúc', customer: 'Khách Mai' })
    await assert.rejects(readWorkbook(await mk(['Khách hàng', 'Số lượng'], ['a', 1]), { columns: ORDER_COLUMNS }), /Mặt hàng/)
  })
})

describe('ghi đơn vào database', () => {
  // Gọi đúng hàm SQL create_order như server (rpc), lỗi ném theo dạng dbError
  const creator = (pg) => async (o) => {
    try {
      await pg.query('select create_order($1::jsonb)', [JSON.stringify({ type: 'out', partner_id: o.partner_id, order_date: o.order_date, note: o.note, paid: o.paid, items: o.items.map(({ product_id, qty, price }) => ({ product_id, qty, price })) })])
    } catch (e) {
      throw Object.assign(new Error(e.message), { db: true, code: e.code })
    }
  }

  it('tạo đơn thật: tổng, đã thanh toán, trừ tồn kho; đơn bị SQL từ chối không ảnh hưởng đơn khác', async () => {
    const pg = await newDb()
    const s = await seed(pg) // hàng tồn 10
    const mk = (line, partner_id, qty, paid = 0) => ({ line, lines: [line], code: '', partner_id, partner_name: 'x', order_date: '2026-12-01', note: 'ghi chú', paid, items: [{ product_id: s.product, name: 'Hàng P1', qty, price: 500 }], total: qty * 500 })
    const res = await createOrders(creator(pg), [mk(2, s.customer, 2, 300), mk(3, s.supplier, 1), mk(4, s.customer, 3)])
    assert.equal(res.saved, 2)
    assert.deepEqual(res.failed.map((f) => f.line), [3])
    assert.match(res.failed[0].reason, /không đúng loại/)
    assert.equal(await stockOf(pg, s.product), 5)
    const { rows } = await pg.query('select id from orders order by code')
    assert.equal(rows.length, 2)
    const o = await orderRow(pg, rows[0].id)
    assert.equal(o.order_date, '2026-12-01')
    assert.deepEqual([o.total, o.paid, o.debt], [1000, 300, 700])
  })

  it('lỗi hệ thống không lộ chi tiết', async () => {
    const res = await createOrders(async () => { throw Object.assign(new Error('relation "x" does not exist'), { db: true, code: '42P01' }) }, [{ line: 2, code: 'Z', items: [] }])
    assert.equal(res.failed[0].reason, 'Không lưu được đơn này')
    assert.equal(res.failed[0].name, 'Đơn Z')
  })
})
