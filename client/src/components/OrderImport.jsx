import ImportSheet from './ImportSheet.jsx'

/** Nhập đơn hàng bán từ file Excel (mỗi dòng 1 mặt hàng, dòng cùng Mã đơn gộp thành 1 đơn). */
export default function OrderImport({ close }) {
  return (
    <ImportSheet
      close={close}
      title="Import Excel đơn hàng"
      path="/import/orders"
      noun="đơn hàng"
      hint="Mỗi dòng là 1 mặt hàng, các dòng cùng Mã đơn gộp thành 1 đơn; đơn có dòng lỗi thì bỏ cả đơn. Import lại cùng file sẽ tạo đơn trùng."
    />
  )
}
