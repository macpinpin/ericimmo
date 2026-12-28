import type { ReactNode } from 'react'
import BrandHeader from '@/components/BrandHeader'

export default function ActivationLayout({children}: {children: ReactNode}) {
  return (
    <>
      <BrandHeader />
      {children}
    </>
  )
}
