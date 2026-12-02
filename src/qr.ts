import qrcode from 'qrcode-generator'

// Dibuja `text` como código QR en `canvas`, en blanco y negro y con su margen. El texto queda también
// en `data-url` (es lo mismo que lee cualquiera que escanee el QR; las pruebas lo leen de ahí).
export function drawQr(canvas: HTMLCanvasElement, text: string): void {
  canvas.dataset.url = text
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const quiet = 4 // margen blanco que piden los lectores de QR, en módulos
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
