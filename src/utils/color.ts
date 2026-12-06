import { createCanvasElement } from "../utils/dom"
import { Color } from "../color/color"

export function getAverageColor(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  blockSize: number = 5
): Color {
  let data: ImageData
  try {
    data = context.getImageData(0, 0, width, height)
  } catch (e) {
    console.error("Error: " + e)
    return Color.black
  }

  let r = 0,
    g = 0,
    b = 0
  const length = data.data.length

  let i = 0
  let count = 0
  for (i += blockSize * 4; i < length; i += blockSize * 4) {
    ++count
    r += data.data[i]
    g += data.data[i + 1]
    b += data.data[i + 2]
  }

  // ~~ used to floor values
  r = ~~(r / count)
  g = ~~(g / count)
  b = ~~(b / count)

  return new Color(r, g, b, 255)
}

export function getDominantColor(context: CanvasRenderingContext2D, imageSource: CanvasImageSource): Color {
  context.drawImage(imageSource, 0, 0, 1, 1)
  const i = context.getImageData(0, 0, 1, 1).data
  return new Color(i[0], i[1], i[2], i[3])
}

let colorsCanvas: HTMLCanvasElement | null = null
let context: CanvasRenderingContext2D | null = null

export function getColors(imageSource: CanvasImageSource, block: number = 2): Color[] {
  if (!colorsCanvas) {
    colorsCanvas = createCanvasElement()
    colorsCanvas.width = block
    colorsCanvas.height = block
    context = colorsCanvas.getContext("2d", {
      willReadFrequently: true,
    })
  }
  if (!context) {
    return [Color.black]
  }
  if (colorsCanvas.width < block) {
    colorsCanvas.width = block
  }
  if (colorsCanvas.height < block) {
    colorsCanvas.height = block
  }
  context.drawImage(imageSource, 0, 0, block, block)
  const colors = new Array<Color>(block * block)
  for (let i = 0; i < block; i++) {
    for (let j = 0; j < block; j++) {
      const data = context.getImageData(j, i, 1, 1).data
      colors[i * block + j] = new Color(data[0], data[1], data[2], data[3])
    }
  }
  return colors
}
