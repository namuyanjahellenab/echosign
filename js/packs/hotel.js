// Hotel service pack. Data only: no code. Field meanings: see clinic.js.

const WELCOME = {
  id: 'welcome', text: 'Welcome', gloss: ['WELCOME'], type: 'phrase',
  keywords: [['welcome', 'hello', 'hi', 'morning', 'afternoon', 'evening']],
};
const PLEASE_WAIT = {
  id: 'please-wait', text: 'Please wait', gloss: ['PLEASE', 'WAIT'], type: 'phrase',
  keywords: [['wait', 'waiting', 'moment', 'minute']],
};
const ROOM_READY = {
  id: 'room-ready', text: 'Your room is ready', gloss: ['YOUR', 'ROOM', 'READY'], type: 'phrase',
  keywords: [['room'], ['ready', 'prepared', 'done']],
};
const THANK_YOU = {
  id: 'thank-you', text: 'Thank you', gloss: ['THANK-YOU'], type: 'phrase',
  keywords: [['thank', 'thanks']],
};
const TAXI = {
  id: 'taxi', text: 'Do you need a taxi?', gloss: ['TAXI', 'NEED'], type: 'yesno',
  keywords: [['taxi', 'cab', 'car', 'transport', 'ride', 'boda']],
};

const CONFIRM = {
  id: 'confirm', text: 'Is this correct?', gloss: ['CORRECT'], type: 'yesno',
  keywords: [['correct', 'right', 'true']],
};
const RECAP = {
  id: 'recap', text: 'Let me check your answers', gloss: ['CHECK', 'YOUR', 'ANSWER'], type: 'phrase',
  keywords: [['check', 'answers', 'recap', 'summary']],
};

export default {
  id: 'hotel',
  name: 'Hotel',
  icon: 'bed',
  description: 'Check-in, room services and checkout',
  startLabel: 'Start hotel check-in',
  person: 'guest',

  // Picture board. Field meanings: see clinic.js.
  board: {
    title: 'Tap what you need',
    bodyParts: [],
    itemsTitle: 'What do you need?',
    items: [
      { id: 'bed', label: 'Bed', picture: 'bed' },
      { id: 'towels', label: 'Towels', picture: 'towels' },
      { id: 'food', label: 'Food', picture: 'food' },
      { id: 'water', label: 'Water', picture: 'water' },
      { id: 'taxi', label: 'Taxi', picture: 'taxi' },
      { id: 'key', label: 'Key', picture: 'key' },
      { id: 'wifi', label: 'Wi-Fi', picture: 'wifi' },
      { id: 'cleaning', label: 'Cleaning', picture: 'cleaning' },
      { id: 'wake-up', label: 'Wake-up call', picture: 'wake-up' },
      { id: 'help', label: 'Help', picture: 'help', urgent: 'Guest needs help' },
      { id: 'doctor', label: 'Doctor', picture: 'doctor', urgent: 'Guest needs medical help' },
      { id: 'not-safe', label: 'Not safe', picture: 'not-safe', urgent: 'Guest does not feel safe' },
    ],
  },

  urgentRules: [],

  vocabulary: [
    'yes', 'no', 'room', 'bed', 'towel', 'towels', 'breakfast', 'food', 'water', 'taxi', 'key', 'wifi',
    'password', 'cleaning', 'wake up', 'morning', 'tonight', 'today', 'tomorrow', 'night', 'nights',
    'checkout', 'booking', 'airport', 'bus', 'ok', 'good', 'problem', 'broken', 'noise', 'cold', 'hot',
    'shower', 'light', 'help', 'one', 'two', 'three',
  ],

  visitName: 'Hotel stay',
  endLabel: 'End stay',
  endedTitle: 'Stay ended',
  confirm: CONFIRM,
  recap: RECAP,

  quickPhrases: [WELCOME, PLEASE_WAIT, ROOM_READY, THANK_YOU],

  phrases: [
    WELCOME, PLEASE_WAIT, ROOM_READY, THANK_YOU, RECAP, CONFIRM,
    {
      id: 'follow-me', text: 'Please follow me', gloss: ['PLEASE', 'FOLLOW-ME'], type: 'phrase',
      keywords: [['follow', 'this way']], also: ['come with me', 'this way please'],
    },
    {
      id: 'key-here', text: 'Here is your key', gloss: ['KEY', 'HERE'], type: 'phrase',
      keywords: [['key', 'card'], ['here', 'take']],
    },
    {
      id: 'understand', text: 'Do you understand?', gloss: ['YOU', 'UNDERSTAND'], type: 'yesno',
      keywords: [['understand', 'clear']],
    },
  ],

  steps: [
    {
      id: 'checkin',
      title: 'Check-in',
      kind: 'form',
      questions: [
        {
          id: 'name', label: 'Name', input: 'text', text: 'What is your name?', gloss: ['YOUR', 'NAME', 'WHAT'], type: 'open',
          keywords: [['name', 'called']],
        },
        {
          id: 'guests', label: 'Guests', input: 'number', confirm: true, max: 20, unit: { one: 'guest', many: 'guests' }, text: 'How many guests?', gloss: ['PEOPLE', 'HOW-MANY'], type: 'number',
          keywords: [['guests', 'guest', 'people', 'persons', 'adults', 'children']],
        },
        {
          id: 'nights', label: 'Nights', input: 'number', confirm: true, max: 90, unit: { one: 'night', many: 'nights' }, text: 'How many nights?', gloss: ['NIGHT', 'HOW-MANY'], type: 'number',
          keywords: [['nights', 'night', 'days', 'stay', 'staying', 'long']],
        },
        {
          id: 'booking', label: 'Booking', input: 'yesno', text: 'Do you have a booking?', gloss: ['YOU', 'BOOKING', 'HAVE'], type: 'yesno',
          keywords: [['booking', 'booked', 'reservation', 'reserved']],
        },
        {
          id: 'id', label: 'ID shown', input: 'yesno', text: 'Can I see your ID?', gloss: ['YOUR', 'ID', 'SHOW-ME'], type: 'yesno',
          keywords: [['id', 'identity', 'passport', 'card', 'identification']],
        },
      ],
    },
    {
      id: 'room',
      title: 'Room and services',
      kind: 'questions',
      questions: [
        {
          id: 'towels', text: 'Do you need extra towels?', gloss: ['TOWEL', 'MORE', 'NEED'], type: 'yesno',
          keywords: [['towel', 'towels']],
        },
        {
          id: 'breakfast', text: 'Would you like breakfast?', gloss: ['BREAKFAST', 'WANT'], type: 'yesno',
          keywords: [['breakfast', 'food', 'eat', 'meal']],
        },
        {
          id: 'wake-up', text: 'What time should we wake you?', gloss: ['WAKE-UP', 'TIME', 'WHAT'], type: 'open',
          keywords: [['wake', 'alarm', 'morning call', 'wake-up']],
        },
        TAXI,
        {
          id: 'room-ok', text: 'Is everything OK with your room?', gloss: ['YOUR', 'ROOM', 'OK'], type: 'yesno',
          keywords: [['ok', 'okay', 'fine', 'everything', 'alright', 'problem'], ['room']],
        },
      ],
    },
    {
      id: 'checkout',
      title: 'Checkout',
      kind: 'questions',
      questions: [
        {
          id: 'stay-good', text: 'Was your stay good?', gloss: ['YOUR', 'STAY', 'GOOD'], type: 'yesno',
          keywords: [['stay', 'enjoy', 'enjoyed', 'good', 'nice']],
        },
        { ...TAXI, id: 'taxi-checkout' },
        {
          id: 'key-returned', text: 'Have you returned your room key?', gloss: ['KEY', 'RETURN'], type: 'yesno',
          keywords: [['key', 'card'], ['return', 'returned', 'back', 'give']],
        },
      ],
    },
    {
      id: 'summary',
      title: 'Stay summary',
      kind: 'summary',
      questions: [],
      fields: [
        { label: 'Name', from: 'name' },
        { label: 'Guests', from: 'guests' },
        { label: 'Nights', from: 'nights' },
        { label: 'Booking', from: 'booking' },
        { label: 'ID shown', from: 'id' },
        { label: 'Extra towels', from: 'towels' },
        { label: 'Breakfast', from: 'breakfast' },
        { label: 'Wake-up time', from: 'wake-up' },
        { label: 'Taxi', from: 'taxi' },
        { label: 'Room OK', from: 'room-ok' },
        { label: 'Stay good', from: 'stay-good' },
        { label: 'Taxi at checkout', from: 'taxi-checkout' },
        { label: 'Key returned', from: 'key-returned' },
      ],
    },
  ],
};
