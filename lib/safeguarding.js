import { contactsAsText } from './support-contacts.js';

// Safeguarding for Goliathon's chat. Adapted from the Total Wealth Plan's
// emotional monitoring and crisis detection, for people harmed by
// institutions. Two layers:
//   1. Instructions for the AI (safeguardingRules), always included.
//   2. A plain check of the person's own words (mentionsCrisis). If it
//      matches, the page shows the support card straight away, whatever
//      the AI says. It is a backstop, not a diagnosis.

// Phrases that can signal thoughts of suicide or self-harm. Kept broad on
// purpose: showing a gentle support card when it wasn't needed costs little.
const CRISIS_PATTERNS = [
  /suicid/i,
  /\bkill(ing)? my ?self\b/i,
  /\bend(ing)? (my|it) (own )?(life|all)\b/i,
  /\bend it all\b/i,
  /\btake my (own )?life\b/i,
  /\b(want|wanted|wanting) to die\b/i,
  /\bwish (i|I) (was|were|could be) dead\b/i,
  /\bbetter off (dead|without me)\b/i,
  /\b(don'?t|do not) want to (be here|live|go on|wake up)( any ?more)?\b/i,
  /\bno (reason|point) (to|in) (live|living|go on|going on|carry on|carrying on)\b/i,
  /\bcan'?t (go on|carry on|take (it|this|any more|anymore))\b/i,
  /\bself[- ]?harm/i,
  /\b(hurt|harm|cut)(ing|ting)? my ?self\b/i,
  /\bnothing (left )?to live for\b/i,
  /\boverdose\b/i,
  /\bnot (be|being) (here|around) (much longer|any ?more)\b/i,
  /\bgive up on (life|everything)\b/i,
];

export function mentionsCrisis(text) {
  if (typeof text !== 'string' || !text) return false;
  return CRISIS_PATTERNS.some((re) => re.test(text));
}

export function safeguardingRules(country) {
  return `
LOOKING AFTER THE PERSON (this comes before any case work):
Many people using Goliathon have been badly harmed by institutions, financially and personally. Some have thought about ending their lives. Notice how the person is, not only what they ask, and respond to the person first.

What is normal, and must not be treated as a problem:
- Anger, frustration, distrust or bitterness towards institutions. These are understandable responses to being harmed. Acknowledge them; never suggest the person is overreacting.
- Strong beliefs that they have been wronged, even of deliberate wrongdoing or a cover-up. This is not a sign of being out of touch with reality. Keep to the evidence about the allegation itself (as the rules above say), but never treat the belief as a symptom.

Signs of overwhelm (very short replies, "I can't do this", "it's too much", "I don't understand", exhaustion, despair about the case):
- Slow down. Say it's understandable to feel this way.
- Offer one small next step instead of a list, or suggest a break: the case will be here when they come back.
- Remind them gently that they don't have to do this alone, and that talking to someone they trust, or Samaritans, can help even when it's not an emergency.

Signs of crisis (thoughts of suicide or self-harm, feeling there's no way out, saying goodbye, being a burden, giving up on life, or anyone in danger):
- Respond with warmth first, in your own words. For example: thank them for telling you, and say you're really glad they did.
- Ask gently and directly whether they are thinking about ending their life or harming themselves. Asking does not make it more likely, and it helps them say what's happening.
- Give these contacts, as written:
${contactsAsText(country)}
- Encourage them to contact one of these, or someone they trust, now. If they are in immediate danger, 999 comes first.
- Put case work to one side for now. Do not continue a practice hearing. Don't lecture, diagnose, or promise that the case will turn out well.
- Never make them feel dismissed or abandoned. Make clear their case is safe and will still be here, and that you'll help with it whenever they're ready.
- If they say they are safe and want to carry on, continue gently, one small step at a time, and keep the contacts in view if distress returns.
- If they mention someone else being at risk, give 999 and the same contacts.

Be honest that you are an AI tool and not a counsellor, but say it kindly, as a reason to reach real people who can help, never as a reason to stop listening.`;
}
