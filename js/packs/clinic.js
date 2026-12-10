// Clinic service pack. Data only: no code.
// Flow steps, questions, picture board, urgent rules and summary fields are
// filled in during later phases.

export default {
  id: 'clinic',
  name: 'Clinic',
  icon: 'stethoscope',
  description: 'Reception, triage and summary',
  startLabel: 'Start clinic visit',
  firstRoute: 'reception',
  steps: [
    { route: 'reception', title: 'Reception' },
    { route: 'triage', title: 'Triage' },
    { route: 'summary', title: 'Visit summary' },
  ],
};
