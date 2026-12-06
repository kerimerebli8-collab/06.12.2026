import { z } from 'zod'
import { router, protectedProcedure } from './webdev-adapter.mjs'
import { NOTE_LIMITS, myNote, saveNote } from './notes.mjs'

const stroke = z.array(z.number().int().min(0).max(255)).min(4).max(2 + 2 * NOTE_LIMITS.points)

export const gameRouter = router({
  // Add gameplay writes and Stripe Checkout creation as protectedProcedure
  // mutations. Derive the buyer/save owner from ctx.user, never browser input.
  player: protectedProcedure.query(({ ctx }) => ({ id: ctx.user.id, name: ctx.user.name })),
  // One hand-drawn note per account; the owner always comes from the session.
  notes: router({
    mine: protectedProcedure.query(({ ctx }) => myNote(ctx.user.id)),
    save: protectedProcedure
      .input(z.object({ x: z.number(), z: z.number(), strokes: z.array(stroke).min(1).max(NOTE_LIMITS.strokes) }))
      .mutation(({ ctx, input }) => saveNote(ctx.user.id, input)),
  }),
})
