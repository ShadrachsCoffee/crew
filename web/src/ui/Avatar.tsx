// Profile photos (docs/profiles.md). <Avatar id name /> shows a person's photo, or their initials if they have none or
// the viewer can't see it. One list of who has a photo (GET /profile/photos) is shared by every avatar on the page.
import { useRef, useState, type ReactNode } from 'react'
import { initials, PHOTO_SIZE } from '../../../shared/profile'
import { api, useAction, useApi } from '../lib/api'
import { Button, cx, ErrorNote, toast } from './kit'

const SIZE = { xs: 'h-6 w-6 text-[10px]', sm: 'h-8 w-8 text-[11.5px]', md: 'h-11 w-11 text-[14px]', lg: 'h-20 w-20 text-[24px]', xl: 'h-28 w-28 text-[32px]' } as const

export function usePhotos() {
  return useApi<Record<number, number>>('/profile/photos', { staleTime: 5 * 60_000 })
}

export function Avatar({ id, name, size = 'sm', photoAt, className }: { id: number; name: string; size?: keyof typeof SIZE; photoAt?: number | null; className?: string }) {
  const photos = usePhotos()
  const v = photoAt !== undefined ? photoAt : (photos.data?.[id] ?? null)
  const [broken, setBroken] = useState<number | null>(null)
  const show = v != null && broken !== v
  return (
    <span className={cx('inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full bg-hover font-medium text-muted', SIZE[size], className)} aria-hidden={!show}>
      {show ? <img src={`/api/profile/${id}/photo?v=${v}`} alt={name} className="h-full w-full object-cover" loading="lazy" onError={() => setBroken(v)} /> : initials(name)}
    </span>
  )
}

/** Shrinks and center-crops a picked photo to a square JPEG in the browser, so only a small file is sent. */
async function squareJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error('That photo couldn’t be read. Try a JPEG or PNG.'))
      i.src = url
    })
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const out = Math.min(PHOTO_SIZE, side)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = out
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out)
    return canvas.toDataURL('image/jpeg', 0.85)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Photo with Add / Change / Remove, for the person's own profile or the leaders over them. */
export function PhotoEditor({ id, name, photoAt, size = 'xl' }: { id: number; name: string; photoAt: number | null; size?: 'lg' | 'xl' }) {
  const input = useRef<HTMLInputElement>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const save = useAction((data: string) => api(`/profile/${id}/photo`, { method: 'PUT', body: { data } }))
  const remove = useAction(() => api(`/profile/${id}/photo`, { method: 'DELETE' }))
  const pick = async (f: File | undefined) => {
    if (!f) return
    setErr(null)
    setBusy(true)
    try {
      const data = await squareJpeg(f)
      await save.mutateAsync(data)
      toast('Photo saved.')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That photo couldn’t be saved.')
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  return (
    <div className="flex items-center gap-4">
      <Avatar id={id} name={name} size={size} photoAt={photoAt} />
      <div className="flex flex-col items-start gap-2">
        <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon="upload" loading={busy} onClick={() => input.current?.click()}>
            {photoAt ? 'Change photo' : 'Add a photo'}
          </Button>
          {photoAt != null && (
            <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: () => toast('Photo removed.') })}>
              Remove
            </Button>
          )}
        </div>
        <ErrorNote error={err ?? remove.error} />
      </div>
    </div>
  )
}

/** A name with the person's photo (or initials) in front, for lists and rows. */
export function WithPhoto({ id, name, children, size = 'sm' }: { id: number; name: string; children?: ReactNode; size?: 'xs' | 'sm' | 'md' }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2.5">
      <Avatar id={id} name={name} size={size} />
      <span className="min-w-0">{children ?? name}</span>
    </span>
  )
}
