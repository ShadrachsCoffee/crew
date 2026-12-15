import type { Env } from './core'

/**
 * Send a plain-text email. Uses Resend (https://resend.com) when RESEND_API_KEY and EMAIL_FROM are set
 * (Wrangler secrets); otherwise nothing is sent and the caller records "not_configured" so the order still saves.
 */
export async function sendEmail(env: Env, to: string, subject: string, text: string): Promise<{ status: 'sent' | 'not_configured' | 'failed'; error?: string }> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { status: 'not_configured' }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }),
    })
    return res.ok ? { status: 'sent' } : { status: 'failed', error: `HTTP ${res.status}` }
  } catch (e) {
    return { status: 'failed', error: String(e) }
  }
}
