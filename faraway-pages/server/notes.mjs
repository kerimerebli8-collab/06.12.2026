// Hand-drawn notes: each signed-in traveller may leave one drawing somewhere on the hill (drawing
// again replaces it). Other travellers find a random handful as glowing flowers in the grass.
//
// Drawing format (also produced by src/ui/notepad.ts): strokes = [[colour, width, x0, y0, x1, y1, …], …]
// with integers in 0..255 on a 256×256 sheet. The server re-validates everything it stores.
import mysql from 'mysql2/promise'
import { TRPCError } from '@trpc/server'

export const NOTE_LIMITS = { colours: 4, widths: 3, strokes: 120, points: 1600, radius: 62 }
const SAVE_EVERY_MS = 15_000

let pool = null
function db() {
  if (!pool) pool = mysql.createPool({ uri: process.env.DATABASE_URL, connectionLimit: 4, waitForConnections: true })
  return pool
}

/** Returns clean strokes, or null when the drawing is empty or breaks a limit. */
export function cleanStrokes(strokes) {
  if (!Array.isArray(strokes) || strokes.length < 1 || strokes.length > NOTE_LIMITS.strokes) return null
  let points = 0
  for (const s of strokes) {
    if (!Array.isArray(s) || s.length < 4 || s.length % 2 !== 0) return null
    for (const v of s) if (!Number.isInteger(v) || v < 0 || v > 255) return null
    if (s[0] >= NOTE_LIMITS.colours || s[1] >= NOTE_LIMITS.widths) return null
    points += (s.length - 2) / 2
    if (points > NOTE_LIMITS.points) return null
  }
  return strokes.map(s => s.slice())
}

function toNote(row) {
  let strokes = []
  try {
    strokes = cleanStrokes(JSON.parse(row.drawing)?.s) ?? []
  } catch {
    strokes = []
  }
  return { id: row.id, x: Number(row.x), z: Number(row.z), strokes }
}

export async function myNote(userId) {
  const [rows] = await db().query('SELECT `id`, `x`, `z`, `drawing` FROM `notes` WHERE `userId` = ? LIMIT 1', [userId])
  return rows.length ? toNote(rows[0]) : null
}

const lastSave = new Map()

export async function saveNote(userId, input) {
  const { x, z } = input
  if (![x, z].every(v => typeof v === 'number' && Number.isFinite(v)) || Math.hypot(x, z) > NOTE_LIMITS.radius) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'That spot is too close to the edge of the world.' })
  }
  const strokes = cleanStrokes(input.strokes)
  if (!strokes) throw new TRPCError({ code: 'BAD_REQUEST', message: 'The drawing is empty or too large.' })
  const now = Date.now()
  if (now - (lastSave.get(userId) ?? 0) < SAVE_EVERY_MS) {
    throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Please wait a moment before drawing again.' })
  }
  lastSave.set(userId, now)
  const drawing = JSON.stringify({ v: 1, s: strokes })
  await db().query(
    'INSERT INTO `notes` (`userId`, `x`, `z`, `drawing`) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE `x` = VALUES(`x`), `z` = VALUES(`z`), `drawing` = VALUES(`drawing`)',
    [userId, round2(x), round2(z), drawing],
  )
  return myNote(userId)
}

export async function randomNotes(count) {
  const n = Math.max(1, Math.min(16, Math.floor(count) || 12))
  const [rows] = await db().query('SELECT `id`, `x`, `z`, `drawing` FROM `notes` WHERE `hidden` = 0 ORDER BY RAND() LIMIT ?', [n])
  return rows.map(toNote).filter(note => note.strokes.length)
}

/** One visible note by id, or null (the shared-hill room only passes ids around). */
export async function noteById(id) {
  const [rows] = await db().query('SELECT `id`, `x`, `z`, `drawing` FROM `notes` WHERE `id` = ? AND `hidden` = 0 LIMIT 1', [id])
  const note = rows.length ? toNote(rows[0]) : null
  return note && note.strokes.length ? note : null
}

/** Public, read-only: anyone (signed in or not) may find other travellers' notes. */
export function registerNoteRoutes(app) {
  app.get('/api/notes/random', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      res.json({ notes: await randomNotes(Number(req.query.n)) })
    } catch (err) {
      console.warn('[notes] random failed:', err?.message ?? err)
      res.status(503).json({ notes: [], error: 'unavailable' })
    }
  })
  // A note someone on the same hill has just left (the room relays its id).
  app.get('/api/notes/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const raw = String(req.params.id)
    const id = /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : 0
    if (!id || id > 2_147_483_647) return res.status(400).json({ note: null, error: 'bad id' })
    try {
      const note = await noteById(id)
      res.status(note ? 200 : 404).json({ note })
    } catch (err) {
      console.warn('[notes] by id failed:', err?.message ?? err)
      res.status(503).json({ note: null, error: 'unavailable' })
    }
  })
}

const round2 = v => Math.round(v * 100) / 100
