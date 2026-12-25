const gapColors = ['#9bd0a7', '#bfd68d', '#e3d581', '#f0be7b', '#efa384', '#e98c83', '#dc767a']

export function colorForGap(gap: number, count: number) {
  return gapColors[Math.round(gap * (gapColors.length - 1) / (count - 1))]
}
