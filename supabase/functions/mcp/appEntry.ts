// The app functions the MCP write tools reuse, so the AI runs the same code as the site.
// Bundled into app.gen.js by scripts/build-mcp-app.mjs (run by `npm run deploy:mcp`).
export {
  completeWorkout,
  createWorkout,
  unassignWorkoutAssignment,
  updateAssignedWorkout,
} from '@/lib/api/workouts'
export { loadTemplateWithRoutinesForWorkoutCreate } from '@/lib/api/templateLoader'
export { syncTemplateEstimatedDuration } from '@/lib/api/sheetDuration'
export { buildProtocolParams } from '@/lib/import/schedeImport'
export { PROTOCOL_REGISTRY } from '@/lib/protocols/registry'
export { assignProgramToAthlete } from '@/lib/api/programs'
export { createAndConnectAtleta, findAtletaByEmail, inviteExistingAtleta } from '@/lib/api/ptAthletes'
export {
  acceptConnection,
  getCededAthletes,
  getReceivedAthletes,
  recallAthleteFromTransfer,
  rejectConnection,
  searchPTsForTransfer,
  setAthletePtActive,
  terminateConnection,
  transferAthleteToPt,
} from '@/lib/api/connections'
export { assignAthleteToCollaborators, revokeAthleteCollaborator } from '@/lib/api/collaborators'
export { listAthleteCategories, setAthleteCategory } from '@/lib/api/athleteCategories'
export { getChatMessages, getUserChats } from '@/lib/api/messages'
export { broadcastMessageToAthletes } from '@/lib/api/broadcastToAthletes'
export { buildPublicEventInsert } from '@/lib/api/publicEvents'
export { fetchOwnPayments, fetchPTBillingOverview } from '@/lib/api/ptBilling'
export { activateNutritionPlan, createNutritionPlan, listNutritionPlansForAtleta } from '@/lib/api/nutrition/plans'
export { listDiaryEntries } from '@/lib/api/nutrition/diary'
export {
  addExerciseToStep,
  addStep,
  assignCourseToAthletes,
  createCourse,
  listPTCourses,
  publishCourse,
} from '@/lib/api/courses'
export { syncAppointmentToGoogleCalendar } from '@/lib/api/googleCalendarSync'
