/**
 * Weekly Bible verse (decided by Dustin, Dec 16, 2026; weekly instead of daily the same day): one Bible verse per
 * Mon–Sat week (no translation named since Dec 21, 2026), the same for every shop, shown on My schedule and the manager and regional dashboards.
 * Admins choose verses ahead in Settings → Weekly verse; a week nobody chose uses the starter list below in rotation.
 * No devotionals. Anyone can hide it for themselves (users.hide_verse).
 * Stored in daily_verses keyed by the week's Monday.
 */
import { daysBetween, mondayOf } from './dates'

export interface Verse {
  reference: string
  text: string
}

export type DayVerse = Verse & { chosen: boolean } // chosen = picked by an admin for that week

export const MAX_REFERENCE = 60
export const MAX_VERSE_TEXT = 600

/**
 * Starter list (public-domain wording, so it can live in this public repo). Have the owner read through it before launch; admins can
 * replace any day.
 */
export const STARTER_VERSES: Verse[] = [
  { reference: 'Psalm 118:24', text: 'This is the day which the LORD hath made; we will rejoice and be glad in it.' },
  { reference: 'Colossians 3:23', text: 'And whatsoever ye do, do it heartily, as to the Lord, and not unto men;' },
  { reference: 'Proverbs 3:5–6', text: 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.' },
  { reference: 'Philippians 4:13', text: 'I can do all things through Christ which strengtheneth me.' },
  { reference: 'John 3:16', text: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.' },
  { reference: 'Joshua 1:9', text: 'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.' },
  { reference: 'Matthew 5:16', text: 'Let your light so shine before men, that they may see your good works, and glorify your Father which is in heaven.' },
  { reference: 'Romans 8:28', text: 'And we know that all things work together for good to them that love God, to them who are the called according to his purpose.' },
  { reference: 'Isaiah 40:31', text: 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.' },
  { reference: 'Galatians 6:9', text: 'And let us not be weary in well doing: for in due season we shall reap, if we faint not.' },
  { reference: 'Psalm 46:1', text: 'God is our refuge and strength, a very present help in trouble.' },
  { reference: 'Lamentations 3:22–23', text: "It is of the LORD's mercies that we are not consumed, because his compassions fail not. They are new every morning: great is thy faithfulness." },
  { reference: 'Philippians 4:6', text: 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.' },
  { reference: '1 Thessalonians 5:16–18', text: 'Rejoice evermore. Pray without ceasing. In every thing give thanks: for this is the will of God in Christ Jesus concerning you.' },
  { reference: 'Psalm 23:1', text: 'The LORD is my shepherd; I shall not want.' },
  { reference: 'Micah 6:8', text: 'He hath shewed thee, O man, what is good; and what doth the LORD require of thee, but to do justly, and to love mercy, and to walk humbly with thy God?' },
  { reference: 'Ephesians 4:32', text: "And be ye kind one to another, tenderhearted, forgiving one another, even as God for Christ's sake hath forgiven you." },
  { reference: '1 Corinthians 16:14', text: 'Let all your things be done with charity.' },
  { reference: 'Galatians 5:22–23', text: 'But the fruit of the Spirit is love, joy, peace, longsuffering, gentleness, goodness, faith, meekness, temperance: against such there is no law.' },
  { reference: 'Psalm 37:5', text: 'Commit thy way unto the LORD; trust also in him; and he shall bring it to pass.' },
  { reference: 'Proverbs 16:3', text: 'Commit thy works unto the LORD, and thy thoughts shall be established.' },
  { reference: 'Matthew 11:28', text: 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.' },
  { reference: 'Hebrews 13:2', text: 'Be not forgetful to entertain strangers: for thereby some have entertained angels unawares.' },
  { reference: 'Romans 12:12', text: 'Rejoicing in hope; patient in tribulation; continuing instant in prayer;' },
  { reference: '2 Timothy 1:7', text: 'For God hath not given us the spirit of fear; but of power, and of love, and of a sound mind.' },
  { reference: 'Psalm 121:1–2', text: 'I will lift up mine eyes unto the hills, from whence cometh my help. My help cometh from the LORD, which made heaven and earth.' },
  { reference: 'Isaiah 41:10', text: 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.' },
  { reference: 'John 13:34', text: 'A new commandment I give unto you, That ye love one another; as I have loved you, that ye also love one another.' },
  { reference: '1 Peter 4:10', text: 'As every man hath received the gift, even so minister the same one to another, as good stewards of the manifold grace of God.' },
  { reference: 'Psalm 34:8', text: 'O taste and see that the LORD is good: blessed is the man that trusteth in him.' },
  { reference: 'Matthew 6:34', text: 'Take therefore no thought for the morrow: for the morrow shall take thought for the things of itself. Sufficient unto the day is the evil thereof.' },
  { reference: 'Proverbs 15:1', text: 'A soft answer turneth away wrath: but grievous words stir up anger.' },
  { reference: 'James 1:19', text: 'Wherefore, my beloved brethren, let every man be swift to hear, slow to speak, slow to wrath:' },
  { reference: 'Romans 15:13', text: 'Now the God of hope fill you with all joy and peace in believing, that ye may abound in hope, through the power of the Holy Ghost.' },
  { reference: 'Psalm 19:14', text: 'Let the words of my mouth, and the meditation of my heart, be acceptable in thy sight, O LORD, my strength, and my redeemer.' },
  { reference: 'Matthew 22:39', text: 'And the second is like unto it, Thou shalt love thy neighbour as thyself.' },
  { reference: 'Hebrews 11:1', text: 'Now faith is the substance of things hoped for, the evidence of things not seen.' },
  { reference: 'Psalm 27:1', text: 'The LORD is my light and my salvation; whom shall I fear? the LORD is the strength of my life; of whom shall I be afraid?' },
  { reference: 'Proverbs 27:17', text: 'Iron sharpeneth iron; so a man sharpeneth the countenance of his friend.' },
  { reference: 'Psalm 90:17', text: 'And let the beauty of the LORD our God be upon us: and establish thou the work of our hands upon us; yea, the work of our hands establish thou it.' },
  { reference: 'Philippians 2:3', text: 'Let nothing be done through strife or vainglory; but in lowliness of mind let each esteem other better than themselves.' },
  { reference: 'Psalm 100:2', text: 'Serve the LORD with gladness: come before his presence with singing.' },
  { reference: '1 John 4:19', text: 'We love him, because he first loved us.' },
  { reference: 'Romans 12:10', text: 'Be kindly affectioned one to another with brotherly love; in honour preferring one another;' },
  { reference: 'Matthew 5:9', text: 'Blessed are the peacemakers: for they shall be called the children of God.' },
  { reference: 'Psalm 55:22', text: 'Cast thy burden upon the LORD, and he shall sustain thee: he shall never suffer the righteous to be moved.' },
  { reference: 'John 14:27', text: 'Peace I leave with you, my peace I give unto you: not as the world giveth, give I unto you. Let not your heart be troubled, neither let it be afraid.' },
  { reference: '2 Corinthians 9:7', text: 'Every man according as he purposeth in his heart, so let him give; not grudgingly, or of necessity: for God loveth a cheerful giver.' },
]

/** Counting from this Monday, so the rotation is steady and every shop sees the same verse. */
const ROTATION_START = '2026-01-05'

/** The starter verse for a week (any date in it): rotates through the list one week at a time. */
export function starterVerse(date: string): Verse {
  const n = STARTER_VERSES.length
  const w = Math.floor(daysBetween(ROTATION_START, mondayOf(date)) / 7)
  return STARTER_VERSES[((w % n) + n) % n]
}

/** The verse for a week (any date in it): an admin's choice for that Monday if there is one, else the starter verse. */
export function verseFor(date: string, chosen: Map<string, Verse>): DayVerse {
  const c = chosen.get(mondayOf(date))
  return c ? { ...c, chosen: true } : { ...starterVerse(date), chosen: false }
}

/** Problems with an admin's verse, or [] when it's fine. */
export function verseProblems(v: { reference?: unknown; text?: unknown }): string[] {
  const out: string[] = []
  const ref = typeof v.reference === 'string' ? v.reference.trim() : ''
  const text = typeof v.text === 'string' ? v.text.trim() : ''
  if (!ref) out.push('Add the reference, e.g. Psalm 118:24.')
  if (ref.length > MAX_REFERENCE) out.push(`Keep the reference under ${MAX_REFERENCE} characters.`)
  if (!text) out.push('Add the verse.')
  if (text.length > MAX_VERSE_TEXT) out.push(`Keep the verse under ${MAX_VERSE_TEXT} characters.`)
  return out
}
