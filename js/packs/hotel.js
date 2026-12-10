// Hotel service pack. Data only: no code.
// Flow steps, questions, picture board, urgent rules and summary fields are
// filled in during later phases.

export default {
  id: 'hotel',
  name: 'Hotel',
  icon: 'bed',
  description: 'Check-in, room services and checkout',
  startLabel: 'Start hotel check-in',
  firstRoute: 'checkin',
  steps: [
    { route: 'checkin', title: 'Check-in' },
    { route: 'room', title: 'Room and services' },
    { route: 'checkout', title: 'Checkout' },
  ],
};
