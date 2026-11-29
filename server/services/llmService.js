/**
 * llmService — one LLM API call for Decision Studio (Phase 6).
 *
 * The plan: one AI assistant (not multi-agent), one provider, prompt =
 * user question + INSIGHT summary + FORECAST result + similar past
 * decisions from Memory. The LLM must return the fixed structure:
 * Action / Why / Expected improvement / Risk if ignored.
 *
 * Configuration (root .env, never committed):
 *   LLM_API_KEY  — required for live answers; without it, askLLM returns
 *                  null and the caller uses the templated fallback.
 *   LLM_API_URL  — OpenAI-compatible chat-completions endpoint
 *                  (default https://api.openai.com/v1/chat/completions).
 *   LLM_MODEL    — model name (default gpt-4o-mini).
 *
 * askLLM returns the parsed recommendation object, or null when the LLM
 * is unavailable / the key is missing / the reply cannot be parsed.
 * It never throws for a missing key — the fallback is a feature, not
 * an error (plan section 7: "Build this fallback").
 */

const LLM_API_URL =
  process.env.LLM_API_URL || 'https://api.openai.com/v1/chat/completions';
const LLM_MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';

const SYSTEM_PROMPT = [
  'You are ORION, an organisational intelligence assistant. You answer',
  'only from the project data supplied in the user message — real numbers',
  'from INSIGHT and FORECAST and real past decisions from Memory.',
  'Never invent a number, a person, or a past decision.',
  'Reply with JSON only, exactly this shape:',
  '{"action": "...", "why": "...", "expectedImprovement": "...", "riskIfIgnored": "..."}',
  'The "why" field MUST cite at least one number from the supplied data',
  'and at least one past decision by its title.',
].join(' ');

async function askLLM({ question, context }) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(LLM_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: `Question: ${question}\n\nProject data:\n${context}` },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    if (!text) return null;
    // The model should reply with JSON only; tolerate a code fence.
    const cleaned = text.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);
    if (!parsed.action || !parsed.why) return null;
    return {
      action: String(parsed.action),
      why: String(parsed.why),
      expectedImprovement: String(parsed.expectedImprovement || ''),
      riskIfIgnored: String(parsed.riskIfIgnored || ''),
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { askLLM, llmConfigured: () => Boolean(process.env.LLM_API_KEY) };
