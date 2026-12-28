import Link from 'next/link'

type Props = { title: string; item: string } & (
  | { href: string; onAdd?: never; disabled?: never }
  | { href?: never; onAdd: () => void; disabled?: boolean }
)

export default function ListHeading({ title, item, href, onAdd, disabled }: Props) {
  const action = 'inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl bg-orange-500 px-3 py-2 text-sm font-semibold text-gray-950 transition-colors hover:bg-orange-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-700 disabled:cursor-not-allowed sm:px-5'
  const label = <>+ Ajouter<span className="max-[400px]:sr-only"> {item}</span></>
  return (
    <div className="mb-4 flex min-w-0 items-center justify-between gap-2">
      <h2 className="min-w-0 text-base font-semibold text-gray-900 sm:text-lg">{title}</h2>
      {href ? <Link className={action} href={href}>{label}</Link> :
        <button type="button" className={action} onClick={onAdd} disabled={disabled}>{label}</button>}
    </div>
  )
}
