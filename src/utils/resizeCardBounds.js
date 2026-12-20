// Compensate for the snapped table rowspan while the dragged edge follows the pointer.
export function resizeCardBounds(preview, cellHeight = 100) {
  if (preview.edge === 'top') {
    return { top: 2 + preview.deltaY - (preview.snappedDelta ?? (preview.hourIdx - preview.origHourIdx) * cellHeight), bottom: 2 }
  }
  return { top: 2, bottom: 2 - preview.deltaY + (preview.snappedDelta ?? (preview.slots - preview.origSlots) * cellHeight) }
}

// Cada fila representa media hora aunque su contenido necesite más altura.
export function resizeDistances(heights, origin) {
  const edges = [0]
  for (const height of heights) edges.push(edges.at(-1) + height)
  const distance = index => edges[index] - edges[origin]
  const nearest = delta => {
    const index = heights.findIndex((height, i) => delta < distance(i) + height / 2)
    return index < 0 ? heights.length : index
  }
  return { distance, nearest }
}
