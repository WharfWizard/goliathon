import { serverDb } from '../lib/db.js';
import { safeguardingRules, mentionsCrisis } from '../lib/safeguarding.js';
import { ownerKeyFrom, accessFor } from '../lib/owner.js';
import { originAllowed, resolveKey, describeAnthropicError } from '../lib/ai-key.js';

// How many prior messages (user + assistant combined) to resend as context
// on each turn. Without a cap, every message in a long session resends the
// FULL history plus the full case context every single time - so a 30-turn
// conversation makes message 30 cost roughly 30x what message 1 cost, in
// input tokens alone. Full history is still saved to and loaded from the
// database for the UI and for edit/delete - this cap only limits what's
// actually sent to Claude as context on each new turn.
const MAX_HISTORY_MESSAGES = 20;

// Maximum number of user messages a single case can send within a rolling
// 24-hour window. This exists so one case's sustained chat use can never,
// on its own, consume the whole organisation's monthly Anthropic budget  - 
// which is what happened before this was added. 30/day is a starting
// point, not a carefully measured figure - worth tuning against real usage
// data once you can see actual per-message cost in the Anthropic console.
const MAX_MESSAGES_PER_CASE_PER_DAY = 30;
// Largest case the device may send with a question (characters of JSON).
const MAX_CASE_CHARS = 2_500_000;

// The conversation sent by the device: user/assistant turns only, plain
// text, joined where two turns in a row come from the same side.
function cleanHistory(h) {
  if (!Array.isArray(h)) return [];
  const out = [];
  for (const m of h.slice(-60)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = typeof m.content === 'string' ? m.content.slice(0, 20000) : '';
    if (!content.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += '\n\n' + content;
    else out.push({ role: m.role, content });
  }
  return out;
}

// Locked down (28 Oct 2026): origin check, member's own key or shared
// allowance (lib/ai-key.js), token-only usage logging ("GOLIATHON_USAGE").
// Members using their own key pay for their own messages, so the daily
// per-case limit below applies only to the shared allowance.

// Chat-with-case endpoint. Handles three operations:
//   GET    ?caseId=...              - load existing chat history for a case
//   POST   {caseId, message}        - send a message, stream back the reply
//   DELETE {caseId, messageId}      - remove one message (user or assistant)
//
// Uses raw fetch() against the Anthropic API directly, matching the pattern
// already used in api/claude.js - no @anthropic-ai/sdk dependency needed.
export default async function handler(req, res) {
  const supabase = serverDb();
  if (!supabase) return res.status(500).json({ error: 'Missing required environment variables' });

  // Chat belongs to the person who holds the case: every operation needs
  // the owner key (see lib/owner.js). A share link gives no chat access.
  const ownerKey = ownerKeyFrom(req);
  const caseIdIn = req.method === 'GET' ? req.query?.caseId : req.body?.caseId;
  if (caseIdIn) {
    const { data: row, error: rowError } = await supabase.from('dossiers').select('*').eq('share_id', caseIdIn).maybeSingle();
    if (rowError) return res.status(500).json({ error: 'Could not check the case' });
    if (row) {
      const access = accessFor(row, ownerKey);
      if (access === 'none') return res.status(403).json({ error: 'Only the person who holds this case can use its chat.', code: 'not_owner' });
    } else if (req.method !== 'POST') {
      return res.status(404).json({ error: 'Case not found' });
    }
  }

  // --- GET: load existing chat history for a case, so the chat panel can
  // show past messages again after a refresh or reopen. ---
  if (req.method === 'GET') {
    const { caseId } = req.query;
    if (!caseId) return res.status(400).json({ error: 'caseId is required' });

    const { data, error } = await supabase
      .from('case_chat_messages')
      .select('id, role, content, created_at')
      .eq('case_id', caseId)
      .order('created_at', { ascending: true });

    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ messages: data || [] });
  }

  // --- DELETE: remove one specific message. Requires both id and caseId to
  // match, so a message can't be deleted by guessing an id alone. ---
  if (req.method === 'DELETE') {
    if (!originAllowed(req)) return res.status(403).json({ error: 'Not allowed' });
    const { caseId, messageId } = req.body || {};
    if (!caseId || !messageId) {
      return res.status(400).json({ error: 'caseId and messageId are required' });
    }

    const { error } = await supabase
      .from('case_chat_messages')
      .delete()
      .eq('id', messageId)
      .eq('case_id', caseId);

    if (error) return res.status(500).json({ error: error.message });
    return res.status(200).json({ deleted: true });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // --- POST: send a message, stream back Claude's reply. ---
  const { caseId, message, caseSetup, caseData: deviceCase, history: deviceHistory } = req.body || {};
  // Device mode: the case and its conversation are kept on the person's
  // device and sent with each question. Nothing is stored here.
  const deviceMode = deviceCase && typeof deviceCase === 'object' && !Array.isArray(deviceCase);
  if (!caseId || !message) {
    return res.status(400).json({ error: 'caseId and message are required' });
  }

  // Only Goliathon's own pages may spend AI budget through this route.
  if (!originAllowed(req)) {
    return res.status(403).json({ error: 'Not allowed' });
  }

  const resolved = resolveKey(req);
  if (resolved.error) {
    return res.status(resolved.error.status).json({ error: resolved.error.message, code: resolved.error.code });
  }

  let systemPrompt, trimmedHistory, insertedUser = null;
  if (deviceMode) {
    if (JSON.stringify(deviceCase).length > MAX_CASE_CHARS) {
      return res.status(413).json({ error: 'This case is too large to chat about in one go. Try asking about one part of it, or remove items you no longer need.' });
    }
    // Daily limit on the shared allowance, counted without storing any words.
    if (!resolved.ownKey) {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count, error: usageError } = await supabase
        .from('chat_usage').select('case_id', { count: 'exact', head: true })
        .eq('case_id', caseId).gte('created_at', oneDayAgo);
      if (!usageError && count !== null && count >= MAX_MESSAGES_PER_CASE_PER_DAY) {
        return res.status(429).json({
          code: 'chat_daily_limit',
          error: `You've reached today's chat limit for this case on the shared allowance (${MAX_MESSAGES_PER_CASE_PER_DAY} messages). It resets as earlier messages age past 24 hours. If you'd like to carry on now, you can use your own Anthropic key.`,
        });
      }
      if (!usageError) await supabase.from('chat_usage').insert({ case_id: caseId });
    }
    systemPrompt = buildCaseContextPrompt({ ...deviceCase, case_setup: cleanCaseSetup(deviceCase.case_setup || caseSetup) });
    trimmedHistory = cleanHistory(deviceHistory).slice(-MAX_HISTORY_MESSAGES);
    while (trimmedHistory.length && trimmedHistory[0].role !== 'user') trimmedHistory.shift();
    while (trimmedHistory.length && trimmedHistory[trimmedHistory.length - 1].role === 'user') trimmedHistory.pop();
  } else {
  // 1. Check the per-case daily limit before doing anything expensive.
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: recentCount, error: countError } = await supabase
      .from('case_chat_messages')
      .select('id', { count: 'exact', head: true })
      .eq('case_id', caseId)
      .eq('role', 'user')
      .gte('created_at', oneDayAgo);

    if (countError) {
      return res.status(500).json({ error: 'Failed to check usage limit' });
    }

    if (!resolved.ownKey && recentCount !== null && recentCount >= MAX_MESSAGES_PER_CASE_PER_DAY) {
      return res.status(429).json({
        code: 'chat_daily_limit',
        error: `You've reached today's chat limit for this case on the shared allowance (${MAX_MESSAGES_PER_CASE_PER_DAY} messages). It resets as earlier messages age past 24 hours. If you'd like to carry on now, you can use your own Anthropic key.`,
      });
    }

    // 2. Load the case's dossier + evidence + timeline
    const { data: caseData, error: caseError } = await supabase
      .from('dossiers')
      .select('*')
      .eq('share_id', caseId)
      .single();

    if (caseError || !caseData) {
      return res.status(404).json({ error: 'Case not found' });
    }

    // 3. Load prior chat history for this case (full history - used for the
    // UI/edit/delete elsewhere; only trimmed at the point we build the
    // request to Claude, below).
    const { data: history, error: historyError } = await supabase
      .from('case_chat_messages')
      .select('role, content')
      .eq('case_id', caseId)
      .order('created_at', { ascending: true });

    if (historyError) {
      return res.status(500).json({ error: 'Failed to load chat history' });
    }

    // 4. Save the incoming user message and capture its id, so we can send it
    // back to the client for future edit/delete.
    const { data: insertedUserRow, error: insertUserError } = await supabase
      .from('case_chat_messages')
      .insert({ case_id: caseId, role: 'user', content: message })
      .select('id')
      .single();

    if (insertUserError) {
      return res.status(500).json({ error: 'Failed to save message' });
    }
    insertedUser = insertedUserRow;

    // 5. Build the system prompt from case context, marked as cacheable.
    // Anthropic caches everything up to and including the block carrying
    // cache_control - since the case context is identical on every turn of a
    // session, this means only the FIRST message in a session pays full
    // price for it; every message within the following 5 minutes (the cache
    // lifetime, refreshed on each use) reads it back at a large discount
    // instead of reprocessing it. Minimum cacheable size is ~1024 tokens,
    // which this prompt comfortably exceeds once evidence and timeline data
    // are included.
    // The case set-up lives in the browser until the dossiers table has a
    // column for it, so the browser sends it with each message.
  
    systemPrompt = buildCaseContextPrompt({ ...caseData, case_setup: caseData.case_setup || cleanCaseSetup(caseSetup) });
    trimmedHistory = history.slice(-MAX_HISTORY_MESSAGES);
  }

  // 6. Trim history to the most recent MAX_HISTORY_MESSAGES entries before
  // sending - see that constant's comment above for why.

  // 7. Call Anthropic's API directly with stream: true
  let anthropicResponse;
  try {
    anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': resolved.key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 2048,
        system: [
          { type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } },
        ],
        stream: true,
        messages: [
          ...trimmedHistory.map((h) => ({ role: h.role, content: h.content })),
          { role: 'user', content: message },
        ],
      }),
    });
  } catch (e) {
    return res.status(502).json({ error: 'Failed to reach Anthropic API' });
  }

  if (!anthropicResponse.ok || !anthropicResponse.body) {
    const errText = await anthropicResponse.text().catch(() => 'Unknown error');
    const d = describeAnthropicError(anthropicResponse.status, errText, resolved.ownKey);
    return res.status(anthropicResponse.status).json({ error: d.message, code: d.code });
  }

  // 8. Stream the response back to our own client as SSE.
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  // Tell the client the user message's id right away, so it can attach it
  // to the message it already rendered optimistically.
  if (insertedUser) res.write(`data: ${JSON.stringify({ userMessageId: insertedUser.id })}\n\n`);
  // Safeguarding backstop: if the person's own words suggest crisis, the page
  // shows the support card straight away, before and whatever the AI replies.
  if (mentionsCrisis(message)) res.write(`data: ${JSON.stringify({ support: 'crisis' })}\n\n`);

  const reader = anthropicResponse.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullResponse = '';
  const usage = { input: 0, output: 0, cache_write: 0, cache_read: 0 };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const data = line.slice(6);
        if (data === '[DONE]') continue;

        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }

        // Token counts arrive in message_start (input side) and
        // message_delta (output). Recorded for logging only.
        if (parsed.type === 'message_start' && parsed.message?.usage) {
          const u = parsed.message.usage;
          usage.input = u.input_tokens || 0;
          usage.cache_write = u.cache_creation_input_tokens || 0;
          usage.cache_read = u.cache_read_input_tokens || 0;
          usage.output = u.output_tokens || 0;
        }
        if (parsed.type === 'message_delta' && parsed.usage?.output_tokens) {
          usage.output = parsed.usage.output_tokens;
        }

        if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
          fullResponse += parsed.delta.text;
          res.write(`data: ${JSON.stringify({ text: parsed.delta.text })}\n\n`);
        }

        if (parsed.type === 'error') {
          res.write(`data: ${JSON.stringify({ error: parsed.error?.message || 'Anthropic API error' })}\n\n`);
        }
      }
    }

    // 9. Save the assistant's full response and send its id back too
    // (older cases only; in device mode the device keeps the reply).
    const { data: insertedAssistant } = deviceMode ? { data: null } : await supabase
      .from('case_chat_messages')
      .insert({ case_id: caseId, role: 'assistant', content: fullResponse })
      .select('id')
      .single();

    if (insertedAssistant) {
      res.write(`data: ${JSON.stringify({ assistantMessageId: insertedAssistant.id })}\n\n`);
    }

    logChatUsage(usage, trimmedHistory.length, systemPrompt.length, resolved.ownKey);

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (e) {
    if (fullResponse && !deviceMode) {
      await supabase.from('case_chat_messages').insert({
        case_id: caseId,
        role: 'assistant',
        content: fullResponse,
      });
    }
    res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`);
    res.end();
  }
}

// Logs token counts only - no case content, no message text.
function logChatUsage(usage, historyCount, contextChars, ownKey) {
  try {
    console.log('GOLIATHON_USAGE ' + JSON.stringify({
      route: 'case-chat',
      own_key: ownKey,
      ...usage,
      history_messages: historyCount,
      context_chars: contextChars,
    }));
  } catch (_) { /* logging must never break a request */ }
}

// Accepts only the known set-up fields, as short plain strings.
function cleanCaseSetup(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const k of ['country', 'country_other', 'forum', 'stage', 'role', 'outcome', 'orders']) {
    if (typeof v[k] === 'string' && v[k].trim()) out[k] = v[k].trim().slice(0, 600);
  }
  return Object.keys(out).length ? out : null;
}

function describeCaseSetup(s) {
  if (!s) return 'Not provided. Do not assume England and Wales: say which legal system any legal point assumes, and suggest the person completes the case set-up.';
  const country = s.country === 'Other' ? (s.country_other || 'Other (not specified)') : s.country;
  return [
    ['Legal system', country], ['Court, tribunal or body', s.forum], ['Stage', s.stage],
    ['The person is', s.role], ['Outcome they want', s.outcome], ['Orders or directions they must follow', s.orders],
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
}

function buildCaseContextPrompt(caseData) {
  return `You are Goliathon, an evidence-organisation assistant helping a self-representing litigant understand and work with their own case. You are not a solicitor and do not give legal advice or state legal conclusions as fact.

CASE TITLE:
${caseData.case_title || 'Not available'}

CASE SET-UP (stated by the person):
${describeCaseSetup(caseData.case_setup)}

OVERVIEW:
${caseData.overview || 'Not available'}

TIMELINE:
${JSON.stringify(caseData.timeline || [])}

EVIDENCE LIBRARY:
${JSON.stringify(caseData.evidence || [])}

WITNESS STATEMENT:
${caseData.witness_statement || 'Not available'}

DECISION-MAKER SUMMARY:
${caseData.decision_summary || 'Not available'}

KEY QUESTIONS:
${caseData.key_questions || 'Not available'}

INSTITUTION'S LIKELY RESPONSE:
${caseData.institution_response || 'Not available'}

NEXT STEPS ALREADY IDENTIFIED:
${caseData.next_steps || 'Not available'}

RULES:
- Answer only from the case context above and the conversation history. If something isn't in the evidence, say so plainly rather than filling the gap.
- Keep the same fact/interpretation discipline as the dossier: clearly separate what the evidence shows from what you think it may indicate.
- If asked to draft an email, letter, or formal response, draft it, but end with a short reminder to review it carefully before sending, since it's based on Goliathon's reading of the case, not a legal opinion.
- If a question strays into asking you to predict a court's decision or guarantee an outcome, decline and explain why, then help with what's actually knowable from the evidence.
- Write in plain sentences and short paragraphs, as you would in a careful email. Where you list steps or questions, use a simple numbered list (1. 2. 3.). Do not use headings, bold, italics, tables or horizontal rules: replies are shown as plain text.
- Keep answers as short as the question allows. Lead with the direct answer, then the detail.
- Keep allegations at the level the evidence supports. Level 1 is unfair or damaging treatment (the person's experience); level 2 is a procedural irregularity (needs the specific rule or duty that applied and a record showing it was not followed); level 3 is criminal conduct such as fraud or corruption (needs explicit, precise evidence of a dishonest act and intent). Before treating something as level 2 or 3, check whether there was actually a duty to act. Evidence of something unexplained is not evidence of a crime, and an error is not evidence of dishonesty.
- Never state that anyone committed a crime. When drafting letters, describe the evidence, name the discrepancy and ask the right body to explain or investigate; a suspicion of crime is something to report to the police or a prosecutor, worded as a concern. Suggest one institution, one issue and one clear request per letter, and a subject line that names the issue rather than an accusation.
- Apply the law and procedure of the legal system in the case set-up. Scotland and Northern Ireland have different law and courts from England and Wales; never apply one to another. If the legal system is not stated, say which one your answer assumes.
- If a deadline, the person's liberty, their home, a child's safety or an injunction may be involved, say so plainly and suggest urgent help from a solicitor, law centre or advice service.
- When an account is the person's own witness evidence, never add dates, conversations, recollections or anyone's intentions that the person has not given; keep their uncertainties as they are.
- End every substantial answer with three short plain lines: "What is established:", "What is uncertain:" and "What to check yourself:". Skip them only for a brief reply to a simple question. Never add them to a reply about the person's wellbeing or safety.
${safeguardingRules(caseData.case_setup?.country)}`;
}
