import { sendCredentialsWelcomeEmail } from './emailCopy.ts'
import type { MailResult } from './resendMail.ts'

/** One temporary password per athlete (never a shared one): 12 chars, mixed case, digit and symbol. */
export function generateTemporaryPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const lower = 'abcdefghijkmnpqrstuvwxyz'
  const digits = '23456789'
  const symbols = '!@#$%*?'
  const all = upper + lower + digits + symbols
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length]
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)]
  while (chars.length < 12) chars.push(pick(all))
  // Fisher–Yates so the guaranteed classes are not always in front.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

export type WelcomeEmailPayload = {
  to: string
  firstName: string
  lastName: string
  ptName: string
  temporaryPassword: string
}

export type WelcomeEmailResult = MailResult

export async function sendAthleteWelcomeEmail(
  payload: WelcomeEmailPayload,
): Promise<WelcomeEmailResult> {
  return sendCredentialsWelcomeEmail({
    to: payload.to,
    firstName: payload.firstName,
    lastName: payload.lastName,
    role: 'atleta',
    temporaryPassword: payload.temporaryPassword,
    kind: 'athlete_by_pt',
    ptName: payload.ptName,
  })
}
