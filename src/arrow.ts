export function drawArrow(
  context: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  arrowWidth?: number | null,
  color?: string | null
): void {
  //variables to be used when creating the arrow
  const headLen = 10
  const angle = Math.atan2(toY - fromY, toX - fromX)

  context.save()
  if (color != undefined) {
    context.strokeStyle = color
  }

  //starting path of the arrow from the start square to the end square
  //and drawing the stroke
  context.beginPath()
  context.moveTo(fromX, fromY)
  context.lineTo(toX, toY)
  if (arrowWidth != undefined) {
    context.lineWidth = arrowWidth
  }
  context.stroke()

  //starting a new path from the head of the arrow to one of the sides of
  //the point
  context.beginPath()
  context.moveTo(toX, toY)
  context.lineTo(toX - headLen * Math.cos(angle - Math.PI / 7), toY - headLen * Math.sin(angle - Math.PI / 7))

  //path from the side point of the arrow, to the other side point
  context.lineTo(toX - headLen * Math.cos(angle + Math.PI / 7), toY - headLen * Math.sin(angle + Math.PI / 7))

  //path from the side point back to the tip of the arrow, and then
  //again to the opposite side point
  context.lineTo(toX, toY)
  context.lineTo(toX - headLen * Math.cos(angle - Math.PI / 7), toY - headLen * Math.sin(angle - Math.PI / 7))

  //draws the paths created above
  context.stroke()
  context.restore()
}
