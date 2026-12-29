import type { ReactNode } from 'react'

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <svg role="img" aria-label="eNestWork" className={compact ? 'h-20 w-auto sm:h-30' : 'w-[28vw] h-auto md:w-[400px]'}
      width={compact ? 144 : 400} height={compact ? 144 : 213}
      viewBox={compact ? '78 78 144 144' : '0 88 300 152'} fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M 93.4 108.4 A 80 80 0 0 1 206.6 108.4" stroke="#777777" strokeWidth="2.5" strokeLinecap="round"/>
      <path d="M 111.8 126.8 A 54 54 0 0 1 188.2 126.8" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round"/>
      <path d="M 130.2 145.2 A 28 28 0 0 1 169.8 145.2" stroke="#F97316" strokeWidth="4" strokeLinecap="round"/>
      <circle cx="150" cy="165" r="13" stroke="#FFFFFF" strokeWidth="2.5"/>
      <circle cx="150" cy="165" r="5" fill="#F97316"/>
      <text x="150" y="210" textAnchor="middle" fontFamily="system-ui, sans-serif" fontSize="26" letterSpacing="0.5">
        <tspan fontWeight="700" fill="#F97316">e</tspan>
        <tspan fontWeight="200" fill="#FFFFFF">NestWork</tspan>
      </text>
    </svg>
  )
}

export default function BrandHeader({ children, containerClass }: { children?: ReactNode; containerClass?: string }) {
  return (
    <header className={`no-print bg-gray-900 py-3 text-white sm:py-4 print:hidden ${containerClass ? '' : 'px-4 sm:px-8'}`}>
      <div className={`flex ${containerClass ?? 'mx-auto max-w-5xl'} items-center gap-4 ${children ? 'justify-between' : 'justify-center'}`}>
        <a href="/biens" aria-label="eNestWork – Site public" className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-orange-300">
          <BrandLogo compact />
        </a>
        {children}
      </div>
    </header>
  )
}
