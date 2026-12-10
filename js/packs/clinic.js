// Clinic service pack. Data only: no code.
//
// Each phrase or question has:
//   id        unique within the pack
//   text      the English shown to staff and patient
//   gloss     the sign clips to play, in order (see glossary.js)
//   altGloss  (optional) a different way to sign it, for "Rephrase"
//   type      'yesno' | 'open' | 'number' | 'choice' | 'phrase'
//   keywords  groups of words that point to this entry when staff type or speak.
//             A group matches if any of its words is said.
//   also      (optional) other ways staff may say it, matched as a whole

const PLEASE_WAIT = {
  id: 'please-wait', text: 'Please wait', gloss: ['PLEASE', 'WAIT'], type: 'phrase',
  keywords: [['wait', 'waiting', 'moment', 'minute']],
};
const SIT_DOWN = {
  id: 'sit-down', text: 'Please sit down', gloss: ['PLEASE', 'SIT'], type: 'phrase',
  keywords: [['sit', 'seat', 'seated', 'chair']], also: ['have a seat', 'take a seat'],
};
const DOCTOR_COMING = {
  id: 'doctor-coming', text: 'The doctor is coming', gloss: ['DOCTOR', 'COME'], type: 'phrase',
  keywords: [['doctor', 'clinician', 'medic'], ['coming', 'come', 'comes', 'soon', 'arriving', 'here']],
};
const THANK_YOU = {
  id: 'thank-you', text: 'Thank you', gloss: ['THANK-YOU'], type: 'phrase',
  keywords: [['thank', 'thanks']],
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
  id: 'clinic',
  name: 'Clinic',
  icon: 'stethoscope',
  description: 'Reception, triage and summary',
  startLabel: 'Start clinic visit',
  person: 'patient',      // what the Deaf person is called in this pack

  // Picture board. `picture` is a symbol id in assets/pictures/board.svg.
  // `urgent` (a reason) raises the red URGENT banner as soon as the tile is tapped.
  board: {
    title: 'Tap what you feel',
    bodyTitle: 'Where?',
    bodyParts: [
      { id: 'head', label: 'Head' },
      { id: 'chest', label: 'Chest' },
      { id: 'stomach', label: 'Stomach' },
      { id: 'back', label: 'Back' },
      { id: 'arm', label: 'Arm' },
      { id: 'leg', label: 'Leg' },
    ],
    itemsTitle: 'What do you feel?',
    items: [
      { id: 'pain', label: 'Pain', picture: 'pain' },
      { id: 'fever', label: 'Fever', picture: 'fever' },
      { id: 'cough', label: 'Cough', picture: 'cough' },
      { id: 'vomit', label: 'Vomit', picture: 'vomit' },
      { id: 'diarrhoea', label: 'Diarrhoea', picture: 'diarrhoea' },
      { id: 'dizzy', label: 'Dizzy', picture: 'dizzy' },
      { id: 'bleeding', label: 'Bleeding', picture: 'bleeding', urgent: 'Bleeding reported' },
      { id: 'breathing', label: 'Breathing difficulty', picture: 'breathing', urgent: 'Breathing difficulty reported' },
      { id: 'rash', label: 'Rash', picture: 'rash' },
      { id: 'injury', label: 'Injury', picture: 'injury' },
      { id: 'weak', label: 'Weak', picture: 'weak' },
      { id: 'pregnant', label: 'Pregnant', picture: 'pregnant' },
    ],
  },

  // Combinations that are urgent together (ids from the board).
  urgentRules: [
    { when: ['chest', 'pain'], reason: 'Chest pain reported' },
  ],

  // Word suggestions on the typing board.
  vocabulary: [
    'yes', 'no', 'head', 'headache', 'chest', 'stomach', 'back', 'arm', 'leg', 'neck', 'eye', 'ear', 'tooth',
    'throat', 'pain', 'fever', 'cough', 'vomit', 'vomiting', 'diarrhoea', 'dizzy', 'bleeding', 'breathing',
    'rash', 'injury', 'weak', 'pregnant', 'malaria', 'medicine', 'tablets', 'allergy', 'allergic',
    'today', 'yesterday', 'since yesterday', 'this morning', 'last night', 'days', 'a week', 'weeks', 'a month',
    'mother', 'father', 'child', 'husband', 'wife', 'female', 'male',
  ],

  visitName: 'Clinic visit',
  endLabel: 'End visit',
  endedTitle: 'Visit ended',

  // Signed when the patient is asked to confirm (age, recap).
  confirm: CONFIRM,
  // Signed at the start of the recap on the summary screen.
  recap: RECAP,

  quickPhrases: [PLEASE_WAIT, SIT_DOWN, DOCTOR_COMING, THANK_YOU],

  phrases: [
    PLEASE_WAIT, SIT_DOWN, DOCTOR_COMING, THANK_YOU, RECAP, CONFIRM,
    {
      id: 'hello', text: 'Hello, welcome', gloss: ['HELLO', 'WELCOME'], type: 'phrase',
      keywords: [['hello', 'hi', 'welcome', 'morning', 'afternoon', 'evening']],
    },
    {
      id: 'follow-me', text: 'Please follow me', gloss: ['PLEASE', 'FOLLOW-ME'], type: 'phrase',
      keywords: [['follow', 'come', 'this way']], also: ['come with me', 'this way please'],
    },
    {
      id: 'show-me', text: 'Show me', gloss: ['SHOW-ME'], type: 'phrase',
      keywords: [['show', 'point']],
    },
    {
      id: 'understand', text: 'Do you understand?', gloss: ['YOU', 'UNDERSTAND'], type: 'yesno',
      keywords: [['understand', 'clear', 'follow']],
    },
    {
      id: 'interpreter-coming', text: 'An interpreter is coming', gloss: ['INTERPRETER', 'COME'], type: 'phrase',
      keywords: [['interpreter', 'interpret', 'translator'], ['coming', 'come', 'soon', 'called']],
    },
    {
      id: 'finished', text: 'We are finished. Thank you', gloss: ['FINISH', 'THANK-YOU'], type: 'phrase',
      keywords: [['finished', 'finish', 'done', 'all', 'complete']],
    },
  ],

  // The visit flow. Step kinds:
  //   form       every question must be answered before moving on (input: text | number | choice | picture | yesno)
  //   questions  a checklist the staff work through (Repeat, Rephrase, Skip, Request interpreter)
  //   summary    answer cards, recap to the patient, end the visit
  steps: [
    {
      id: 'reception',
      title: 'Reception',
      kind: 'form',
      questions: [
        {
          id: 'name', label: 'Name', input: 'text',
          text: 'What is your name?', gloss: ['YOUR', 'NAME', 'WHAT'], type: 'open',
          keywords: [['name', 'called']],
        },
        {
          id: 'age', label: 'Age', input: 'number', confirm: true, max: 120, unit: 'years',
          text: 'How old are you?', gloss: ['YOUR', 'AGE', 'HOW-MANY'], type: 'number',
          keywords: [['old', 'age', 'years', 'born']],
        },
        {
          id: 'sex', label: 'Sex', input: 'choice',
          options: [
            { id: 'female', label: 'Female', picture: 'female' },
            { id: 'male', label: 'Male', picture: 'male' },
          ],
          text: 'Are you female or male?', gloss: ['YOU', 'FEMALE', 'MALE', 'WHICH'], type: 'choice',
          keywords: [['female', 'male', 'woman', 'man', 'sex', 'gender']],
        },
        {
          id: 'reason', label: 'Reason', input: 'picture', max: 3,
          text: 'Why did you come today?', gloss: ['WHY', 'COME', 'TODAY'], type: 'open',
          keywords: [['why', 'reason', 'problem', 'wrong', 'help'], ['come', 'came', 'today', 'here', 'visit']],
          also: ['what brings you here', 'what is the problem', 'how can i help you'],
        },
      ],
    },
    {
      id: 'triage',
      title: 'Triage',
      kind: 'questions',
      questions: [
        {
          id: 'pain', text: 'Do you have pain?', gloss: ['YOU', 'PAIN'], altGloss: ['HURT', 'YOU'], type: 'yesno',
          keywords: [['pain', 'painful', 'hurt', 'hurting', 'hurts', 'ache', 'aching', 'sore']],
          also: ['are you in pain'],
        },
        {
          id: 'pain-where', text: 'Where is the pain?', gloss: ['PAIN', 'WHERE'], altGloss: ['SHOW-ME', 'PAIN', 'WHERE'], type: 'open',
          answerWith: 'picture',
          urgentIf: { includes: 'Chest', reason: 'Chest pain reported' },
          keywords: [['where', 'which part', 'location', 'show'], ['pain', 'painful', 'hurt', 'hurts', 'hurting', 'ache', 'sore']],
          also: ['where does it hurt'],
        },
        {
          id: 'duration', text: 'How long have you had it?', gloss: ['PAIN', 'HOW-LONG'], altGloss: ['START', 'WHEN'], type: 'open',
          keywords: [['how long', 'long', 'when', 'start', 'started', 'began', 'days', 'since']],
          also: ['when did it start'],
        },
        {
          id: 'fever', text: 'Do you have fever?', gloss: ['YOU', 'FEVER'], altGloss: ['BODY', 'HOT'], type: 'yesno',
          keywords: [['fever', 'temperature', 'hot', 'feverish', 'malaria']],
        },
        {
          id: 'cough', text: 'Are you coughing?', gloss: ['YOU', 'COUGH'], type: 'yesno',
          keywords: [['cough', 'coughing']],
        },
        {
          id: 'bleeding', text: 'Any bleeding?', gloss: ['BLEEDING'], altGloss: ['BLOOD'], type: 'yesno',
          urgentIf: { value: 'YES', reason: 'Bleeding reported' },
          keywords: [['bleeding', 'bleed', 'blood']],
        },
        {
          id: 'breathing', text: 'Any difficulty breathing?', gloss: ['BREATHE', 'DIFFICULT'], type: 'yesno',
          urgentIf: { value: 'YES', reason: 'Breathing difficulty reported' },
          keywords: [['breathing', 'breathe', 'breath', 'breathless', 'chest']],
        },
        {
          id: 'allergies', text: 'Any allergies?', gloss: ['ALLERGY'], type: 'yesno',
          keywords: [['allergy', 'allergies', 'allergic']],
        },
        {
          id: 'medicines', text: 'Are you taking any medicines?', gloss: ['YOU', 'MEDICINE', 'TAKE'], altGloss: ['MEDICINE', 'NOW'], type: 'yesno',
          keywords: [['medicine', 'medicines', 'medication', 'drugs', 'tablets', 'pills']],
        },
        {
          id: 'pregnant', text: 'Are you pregnant?', gloss: ['YOU', 'PREGNANT'], type: 'yesno',
          keywords: [['pregnant', 'pregnancy', 'expecting']],
        },
      ],
    },
    {
      id: 'summary',
      title: 'Visit summary',
      kind: 'summary',
      questions: [],
      fields: [
        { label: 'Name', from: 'name' },
        { label: 'Age', from: 'age' },
        { label: 'Sex', from: 'sex' },
        { label: 'Reason', from: 'reason' },
        { label: 'Pain location', from: 'pain-where' },
        { label: 'How long', from: 'duration' },
        { label: 'Fever', from: 'fever' },
        { label: 'Allergies', from: 'allergies' },
        { label: 'Medicines', from: 'medicines' },
      ],
    },
  ],
};
