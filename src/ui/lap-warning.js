// Keep the live region mounted while the standings and clocks update.
export const lapWarning = '<div id="lap-warning" role="status" aria-atomic="true"></div>'

export function lapWarningText(issue) {
  switch (issue) {
    case 'off-track':
      return 'Off track · Lap invalid'
    case 'recovery':
      return 'Recover used · Lap invalid'
    case 'partial':
      return 'Partial lap · Lap invalid'
    case 'contact':
      return 'Contact · Lap invalid'
    case 'pit-entry':
      return 'Pit entry · Lap invalid'
    case 'substitute':
      return 'AI lap · Not ranked'
    case 'invalid':
      return 'Lap invalid'
    default:
      return ''
  }
}

export function currentLapWarning(car) {
  return lapWarningText(car.finish ? car.lastLapIssue : car.invalidReason)
}
