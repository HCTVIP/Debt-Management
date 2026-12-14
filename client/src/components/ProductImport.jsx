import ImportSheet from './ImportSheet.jsx'

/** Nhập hàng hóa từ file Excel. */
export default function ProductImport({ close }) {
  return <ImportSheet close={close} title="Import Excel hàng hóa" path="/import/products" noun="hàng hóa" />
}
