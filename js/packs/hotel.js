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

export default {
  id: 'hotel',
  name: 'Hotel',
  icon: 'bed',
  description: 'Check-in, room services and checkout',
  startLabel: 'Start hotel check-in',
  firstRoute: 'checkin',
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

  quickPhrases: [WELCOME, PLEASE_WAIT, ROOM_READY, THANK_YOU],

  phrases: [
    WELCOME, PLEASE_WAIT, ROOM_READY, THANK_YOU,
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
      route: 'checkin',
      title: 'Check-in',
      questions: [
        {
          id: 'name', text: 'What is your name?', gloss: ['YOUR', 'NAME', 'WHAT'], type: 'open',
          keywords: [['name', 'called']],
        },
        {
          id: 'guests', text: 'How many guests?', gloss: ['PEOPLE', 'HOW-MANY'], type: 'number',
          keywords: [['guests', 'guest', 'people', 'persons', 'adults', 'children']],
        },
        {
          id: 'nights', text: 'How many nights?', gloss: ['NIGHT', 'HOW-MANY'], type: 'number',
          keywords: [['nights', 'night', 'days', 'stay', 'staying', 'long']],
        },
        {
          id: 'booking', text: 'Do you have a booking?', gloss: ['YOU', 'BOOKING', 'HAVE'], type: 'yesno',
          keywords: [['booking', 'booked', 'reservation', 'reserved']],
        },
        {
          id: 'id', text: 'Can I see your ID?', gloss: ['YOUR', 'ID', 'SHOW-ME'], type: 'yesno',
          keywords: [['id', 'identity', 'passport', 'card', 'identification']],
        },
      ],
    },
    {
      route: 'room',
      title: 'Room and services',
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
      route: 'checkout',
      title: 'Checkout',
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
  ],
};
