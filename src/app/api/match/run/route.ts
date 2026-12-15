export const dynamic = 'force-dynamic'
import { runMatching } from '../engine'

export const maxDuration = 30

export async function POST() {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') {
    return Response.json({ error: 'Service désactivé en DEV' }, { status: 503 })
  }
  try {
    const result = await runMatching()
    return Response.json(result)
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 500 })
  }
}
