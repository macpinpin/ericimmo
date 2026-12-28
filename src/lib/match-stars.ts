// Compare the unrounded ratio. Exactly 90% is still a four-star match.
export function matchRating(ratio: number) {
  const stars = ratio > 0.9 ? 5 : ratio >= 0.8 ? 4 : ratio >= 0.7 ? 3 :
    ratio >= 0.6 ? 2 : ratio >= 0.5 ? 1 : 0
  return { stars, perfect: ratio === 1 }
}
