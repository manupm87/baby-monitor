import qrcode from 'qrcode-generator'

// Draws `text` as a QR code on `canvas`, in black and white and with its margin. The text is also kept
// in `data-url` (it is what anyone scanning the QR reads; the tests read it from there).
export function drawQr(canvas: HTMLCanvasElement, text: string): void {
  canvas.dataset.url = text
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const quiet = 4 // white margin QR readers need, in modules

  const cell = 6
  const modules = qr.getModuleCount()
  canvas.width = canvas.height = (modules + quiet * 2) * cell
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  for (let row = 0; row < modules; row++)
    for (let col = 0; col < modules; col++)
      if (qr.isDark(row, col)) ctx.fillRect((col + quiet) * cell, (row + quiet) * cell, cell, cell)
}
