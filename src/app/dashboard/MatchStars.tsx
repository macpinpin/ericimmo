import { matchRating } from '@/lib/match-stars'
import styles from './MatchStars.module.css'

export default function MatchStars({ ratio }: { ratio: number }) {
  const { stars, perfect } = matchRating(ratio)
  const label = perfect ? 'Match parfait · 5 étoiles sur 5' : `${stars} étoile${stars === 1 ? '' : 's'} sur 5`
  return (
    <span role="img" aria-label={label} title={label}
      className={`inline-flex max-w-full items-center gap-0.5 align-middle ${perfect ? styles.perfect : ''}`}>
      {[0,1,2,3,4].map(i => (
        <svg key={i} width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"
          className="min-w-0" style={perfect ? {animationDelay: i * 120 + 'ms'} : undefined}>
          <path d="M12 1.8 15.1 8.3 22.3 9.2 17 14.2 18.4 21.4 12 17.9 5.6 21.4 7 14.2 1.7 9.2 8.9 8.3Z"
            strokeLinejoin="round" strokeWidth="1.5"
            fill={i >= stars ? 'none' : perfect ? '#ffdb55' : '#fbbf24'}
            stroke={i >= stars ? '#8391a4' : perfect ? '#fff1aa' : '#a65b00'} />
        </svg>
      ))}
    </span>
  )
}
