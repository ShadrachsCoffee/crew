import type { Env } from './core'

export interface EmailOptions {
  replyTo?: string | null
  attachments?: { filename: string; content: string }[] // content: base64
}

/**
 * Send an email. Uses Resend (https://resend.com) when RESEND_API_KEY and EMAIL_FROM are set (Wrangler secrets);
 * otherwise nothing is sent and the caller records "not_configured" so the order still saves.
 */
export async function sendEmail(env: Env, to: string[], subject: string, text: string, opts: EmailOptions = {}): Promise<{ status: 'sent' | 'not_configured' | 'failed'; error?: string }> {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return { status: 'not_configured' }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text, ...(opts.replyTo ? { reply_to: opts.replyTo } : {}), ...(opts.attachments?.length ? { attachments: opts.attachments } : {}) }),
    })
    if (res.ok) return { status: 'sent' }
    const detail = await res.text().catch(() => '')
    return { status: 'failed', error: `HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}` }
  } catch (e) {
    return { status: 'failed', error: String(e).slice(0, 200) }
  }
}
