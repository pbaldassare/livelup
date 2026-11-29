import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import { READ, WRITE, must, writeGate, type Ctx, type Run } from './catalogTools.ts'

// =====================================================
// Messaggi del PT via MCP: lettura delle chat 1:1 e invio agli atleti attivi.
// L'invio usa il codice del sito (ctx.app, vedi appEntry.ts), richiede l'opt-in e va in audit_logs.
// =====================================================

const uuid = z.string().uuid()

export function registerMessageTools(
  server: McpServer,
  ctx: Ctx,
  run: Run,
  assertMyAthlete: (ctx: Ctx, atletaId: string) => Promise<void>,
) {
  const { db, ptId, app } = ctx
  const write = writeGate(ctx, run)

  server.registerTool(
    'elenca_chat',
    {
      title: 'Elenca chat',
      description: "Chat 1:1 del PT con gli atleti, dalla più recente: nome, ultimo messaggio e quanti messaggi dell'atleta sono ancora da leggere.",
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      type Msg = { content: string | null; created_at: string; is_read: boolean; sender_user_id: string }
      type Chat = { atleta_user_id: string; atleta_profile: { first_name?: string; last_name?: string } | null; messages: Msg[] | null }
      return ((await app.getUserChats(ptId)) as Chat[]).map((c) => {
        const msgs = [...(c.messages ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at))
        const last = msgs[msgs.length - 1]
        return {
          atleta_id: c.atleta_user_id,
          nome: `${c.atleta_profile?.first_name ?? ''} ${c.atleta_profile?.last_name ?? ''}`.trim(),
          da_leggere: msgs.filter((m) => !m.is_read && m.sender_user_id !== ptId).length,
          ultimo_messaggio: last ? { da: last.sender_user_id === ptId ? 'pt' : 'atleta', testo: last.content, inviato: last.created_at } : null,
        }
      })
    }),
  )

  server.registerTool(
    'leggi_messaggi',
    {
      title: 'Leggi messaggi',
      description: 'Ultimi messaggi della chat tra il PT e un atleta, in ordine di tempo. Non li segna come letti.',
      annotations: READ,
      inputSchema: { atleta_id: uuid, limite: z.number().int().min(1).max(100).default(30) },
    },
    run(async (a: { atleta_id: string; limite: number }) => {
      const chat = must(await db.from('chats').select('id').eq('pt_user_id', ptId).eq('atleta_user_id', a.atleta_id).maybeSingle())
      if (!chat) return []
      type Msg = { content: string | null; created_at: string; is_read: boolean; sender_user_id: string; attachment_url: string | null }
      return ((await app.getChatMessages(chat.id, a.limite)) as Msg[]).map((m) => ({
        da: m.sender_user_id === ptId ? 'pt' : 'atleta',
        testo: m.content,
        inviato: m.created_at,
        letto: m.is_read,
        allegato: !!m.attachment_url,
      }))
    }),
  )

  server.registerTool(
    'invia_messaggio',
    {
      title: 'Invia messaggio',
      description:
        "Invia un messaggio di testo, a nome del PT, nella chat 1:1 con uno o più suoi atleti attivi (lo stesso testo a ciascuno). L'atleta lo riceve subito e non si può ritirare. Chiedi sempre conferma al PT, rileggendogli testo e destinatari, prima di usarlo. Richiede la scrittura attiva.",
      annotations: { ...WRITE, openWorldHint: true },
      inputSchema: {
        atleta_ids: z.array(uuid).min(1).max(20),
        testo: z.string().trim().min(1).max(4000),
      },
    },
    write('invia_messaggio', 'messages', async (a: { atleta_ids: string[]; testo: string }) => {
      const ids = [...new Set(a.atleta_ids)]
      for (const id of ids) await assertMyAthlete(ctx, id)
      const inviati = await app.broadcastMessageToAthletes({ ptUserId: ptId, athleteUserIds: ids, content: a.testo })
      return { id: ids[0], inviati, destinatari: ids }
    }),
  )
}
