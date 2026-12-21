// Profiles (requested by Dustin, Dec 21, 2026; docs/profiles.md): a photo and a short bio. My profile for everyone;
// ProfileCard on a person's page for the leaders over them.
import { useState } from 'react'
import { BIO_MAX } from '../../../shared/profile'
import { api, useAction, useApi } from '../lib/api'
import { useApp } from '../App'
import { Avatar, PhotoEditor } from '../ui/Avatar'
import { Button, ErrorNote, Field, Loading, PageHeader, Panel, Textarea, toast } from '../ui/kit'

interface Profile {
  id: number
  name: string
  bio: string | null
  photoAt: number | null
  canEdit: boolean
  self: boolean
}

function BioEditor({ p, placeholder }: { p: Profile; placeholder: string }) {
  const [text, setText] = useState<string | null>(null)
  const value = text ?? p.bio ?? ''
  const save = useAction((bio: string) => api(`/profile/${p.id}/bio`, { method: 'PUT', body: { bio } }))
  const changed = value.trim() !== (p.bio ?? '')
  const over = value.trim().length > BIO_MAX
  return (
    <div className="flex flex-col gap-2">
      <Field label="Bio" hint={`${value.trim().length} / ${BIO_MAX}`} error={over ? `Keep it to ${BIO_MAX} characters.` : null}>
        <Textarea rows={4} value={value} placeholder={placeholder} onChange={(e) => setText(e.target.value)} />
      </Field>
      <ErrorNote error={save.error} />
      {changed && (
        <div className="flex gap-2">
          <Button variant="primary" size="sm" disabled={over} loading={save.isPending} onClick={() => save.mutate(value, { onSuccess: () => (setText(null), toast('Bio saved.')) })}>
            Save bio
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setText(null)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  )
}

export function MyProfilePage() {
  const { me } = useApp()
  const q = useApi<Profile>(`/profile/${me.user.id}`)
  if (!q.data) return <Loading />
  const p = q.data
  return (
    <div className="flex max-w-2xl flex-col gap-5">
      <PageHeader title="My profile" subtitle="A photo and a few words about you, so the people you work for can put a face to your name." />
      <Panel>
        <div className="flex flex-col gap-5">
          <PhotoEditor id={p.id} name={p.name} photoAt={p.photoAt} />
          <BioEditor p={p} placeholder="Where you're from, what you're studying, your go-to drink, what you love about working here…" />
          <p className="text-[12.5px] text-muted">
            Your store manager, regional manager and the company's leaders see your photo and bio. Your coworkers don't. A clear photo of your face works best.
          </p>
        </div>
      </Panel>
    </div>
  )
}

/** On a person's page: their photo and bio, with Change for the leaders over them. */
export function ProfileCard({ id }: { id: number }) {
  const q = useApi<Profile>(`/profile/${id}`)
  const [editing, setEditing] = useState(false)
  if (!q.data) return null
  const p = q.data
  if (!editing)
    return (
      <div className="flex items-start gap-4">
        <Avatar id={p.id} name={p.name} size="lg" photoAt={p.photoAt} />
        <div className="min-w-0 flex-1 pt-1">
          {p.bio ? <p className="whitespace-pre-line text-[13.5px] leading-relaxed">{p.bio}</p> : <p className="text-[13px] text-faint">No bio yet. {p.name.split(' ')[0]} can add one on My profile.</p>}
          {p.canEdit && (
            <button type="button" onClick={() => setEditing(true)} className="mt-1.5 cursor-pointer text-[12.5px] text-faint hover:text-ink">
              {p.photoAt ? 'Change photo or bio' : 'Add a photo or bio'}
            </button>
          )}
        </div>
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <PhotoEditor id={p.id} name={p.name} photoAt={p.photoAt} size="lg" />
      <BioEditor p={p} placeholder="Usually written by the person on My profile." />
      <div>
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Done
        </Button>
      </div>
    </div>
  )
}

/** A person's photo, a line under their name, and their bio: for the owner's thank-you card and anywhere a face helps. */
export function PersonIntro({ id, name, sub }: { id: number; name: string; sub?: string }) {
  const q = useApi<Profile>(`/profile/${id}`)
  return (
    <div className="flex items-start gap-3.5">
      <Avatar id={id} name={name} size="lg" photoAt={q.data ? q.data.photoAt : undefined} />
      <div className="min-w-0 flex-1 pt-1">
        {sub && <div className="text-[13px] text-muted">{sub}</div>}
        {q.data?.bio && <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed">{q.data.bio}</p>}
      </div>
    </div>
  )
}
