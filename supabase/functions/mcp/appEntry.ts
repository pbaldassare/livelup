// The app functions the MCP write tools reuse, so the AI runs the same code as the site.
// Bundled into app.gen.js by scripts/build-mcp-app.mjs (run by `npm run deploy:mcp`).
export { createWorkout, unassignWorkoutAssignment, updateAssignedWorkout } from '@/lib/api/workouts'
export { loadTemplateWithRoutinesForWorkoutCreate } from '@/lib/api/templateLoader'
export { assignProgramToAthlete } from '@/lib/api/programs'
export { createAndConnectAtleta, findAtletaByEmail, inviteExistingAtleta } from '@/lib/api/ptAthletes'
export { setAthletePtActive } from '@/lib/api/connections'
export { listAthleteCategories, setAthleteCategory } from '@/lib/api/athleteCategories'
