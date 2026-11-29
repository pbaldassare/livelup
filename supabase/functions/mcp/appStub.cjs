// Stands in for UI-only packages (icons, spreadsheet parser) that the bundled data layer imports
// but never calls on the server: any property or call returns the stub itself.
const stub = new Proxy(function () {}, {
  get: (_target, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : stub),
  apply: () => stub,
})
module.exports = stub
