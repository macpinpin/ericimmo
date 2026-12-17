import { runMatching } from '../engine'

export async function GET() {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') {
    return Response.json({ error: 'Service désactivé en DEV' }, { status: 503 })
  }
  const result = await runMatching(true)
  return Response.json(result)
}
