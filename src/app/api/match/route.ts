import { runMatching } from './engine'

export async function GET(req: Request) {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'dev') {
    return Response.json({ error: 'Service désactivé en DEV' }, { status: 503 })
  }
  const authHeader = req.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return new Response('Unauthorized', { status: 401 })
  }
  const result = await runMatching()
  return Response.json(result)
}
