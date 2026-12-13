import type { CSSProperties } from 'react'

// Small shared pieces of the card story: timing, motion preference, plural words and the card animations.

export const SLIDE_MS = 5500

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)

export const STYLES = `
@keyframes wr-progress { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes wr-rise { from { opacity: 0; transform: translateY(28px) scale(.97) } to { opacity: 1; transform: none } }
@keyframes wr-pop { 0% { opacity: 0; transform: scale(.55) } 70% { transform: scale(1.06) } 100% { opacity: 1; transform: scale(1) } }
@keyframes wr-drift { 0%,100% { transform: translate(0,0) } 50% { transform: translate(28px,-36px) } }
.wr-rise { animation: wr-rise .7s cubic-bezier(.2,.8,.2,1) both }
.wr-pop { animation: wr-pop .8s cubic-bezier(.2,.9,.3,1.1) both }
.wr-drift { animation: wr-drift 9s ease-in-out infinite }
@media (prefers-reduced-motion: reduce) { .wr-rise, .wr-pop, .wr-drift { animation: none } }
`

export const delay = (ms: number): CSSProperties => ({ animationDelay: `${ms}ms` })

