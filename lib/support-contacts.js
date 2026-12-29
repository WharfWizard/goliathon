// Where to get help now, by part of the UK. One list, used by the chat's
// instructions (api/case-chat.js) and by the support panels on screen.
//
// Checked on 29 December 2026 against the services' own or official pages:
// - NHS 111 mental health option, England: nhs.uk "Where to get urgent help for mental health"
// - NHS 111 option 2, Wales: NHS Wales
// - NHS 24 111 Mental Health Hub and Breathing Space, Scotland: nhs24.scot
// - Lifeline, Northern Ireland: nidirect.gov.uk
// - Samaritans 116 123 and Shout 85258: the services' own sites
// Check again at each review, and whenever a service announces a change.

export const CHECKED_ON = '29 December 2026';

export const EVERYWHERE = [
  { name: 'Emergency', how: 'Call 999 if you or someone else is in danger now, or go to A&E.' },
  { name: 'Samaritans', how: 'Call 116 123, free, any time, day or night. Or email jo@samaritans.org.' },
  { name: 'Shout', how: 'Text SHOUT to 85258, free, any time, if you would rather text than talk.' },
];

export const BY_COUNTRY = {
  'England and Wales': [
    { name: 'NHS 111 (England and Wales)', how: 'Call 111 and choose the mental health option (option 2), any time, for urgent mental health help.' },
  ],
  Scotland: [
    { name: 'NHS 24 (Scotland)', how: 'Call 111 for the Mental Health Hub, free, any time.' },
    { name: 'Breathing Space (Scotland)', how: 'Call 0800 83 85 87. Weekdays 6pm to 2am (Monday to Thursday), and all weekend from 6pm Friday to 6am Monday.' },
  ],
  'Northern Ireland': [
    { name: 'Lifeline (Northern Ireland)', how: 'Call 0808 808 8000, free, any time. Textphone 18001 0808 808 8000.' },
  ],
};

// Contacts for a legal system from the case set-up. When it isn't set,
// show every part of the UK so no one is left without a local number.
export function contactsFor(country) {
  const local = BY_COUNTRY[country]
    || (country ? [] : [...BY_COUNTRY['England and Wales'], ...BY_COUNTRY.Scotland, ...BY_COUNTRY['Northern Ireland']]);
  return [EVERYWHERE[0], EVERYWHERE[1], ...local, EVERYWHERE[2]];
}

export function contactsAsText(country) {
  return contactsFor(country).map((c) => `- ${c.name}: ${c.how}`).join('\n');
}
