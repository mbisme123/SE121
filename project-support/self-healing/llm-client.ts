import type { HealingDecision, LlmClient } from './types.ts';
import { HealingError } from './errors.ts';
import { buildHealingMessages, parseHealingDecision, type DecisionRequest } from './prompt.ts';

export class FakeLlmClient implements LlmClient {
  calls = 0;
  lastRequest?: DecisionRequest;
  private readonly choose: (request: DecisionRequest) => HealingDecision;
  constructor(choose: (request: DecisionRequest) => HealingDecision) { this.choose = choose; }
  async decide(request: DecisionRequest): Promise<HealingDecision> { this.calls++; this.lastRequest = request; return this.choose(request); }
}
export class OpenAiCompatibleLlmClient implements LlmClient {
  private readonly config: { baseUrl: string; apiKey: string; model: string; timeoutMs?: number };
  private readonly fetchImpl: typeof fetch;
  constructor(config: { baseUrl: string; apiKey: string; model: string; timeoutMs?: number }, fetchImpl: typeof fetch = fetch) { this.config = config; this.fetchImpl = fetchImpl; }
  async decide(request: DecisionRequest): Promise<HealingDecision> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 15000);
    try {
      const response = await this.fetchImpl(`${this.config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST', signal: controller.signal, headers: { Authorization: `Bearer ${this.config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.config.model, messages: buildHealingMessages(request), response_format: { type: 'json_object' }, stream: false }),
      });
      if (!response.ok) throw new HealingError('LLM_HTTP_ERROR', `LLM request returned HTTP ${response.status}`);
      let data: { choices?: { message?: { content?: unknown } }[]; usage?: { total_tokens?: unknown } };
      try { data = await response.json() as typeof data; } catch { throw new HealingError('LLM_INVALID_RESPONSE', 'LLM returned an invalid response'); }
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') throw new HealingError('LLM_INVALID_RESPONSE', 'LLM returned no decision');
      const decision = parseHealingDecision(content, request.candidates.map(candidate => candidate.id));
      const tokens = data.usage?.total_tokens;
      if (typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens >= 0) decision.tokens = tokens;
      return decision;
    } catch (error) {
      if (controller.signal.aborted) throw new HealingError('LLM_TIMEOUT', 'LLM request timed out');
      if (error instanceof HealingError) throw error;
      throw new HealingError('LLM_HTTP_ERROR', 'LLM request failed');
    } finally { clearTimeout(timer); }
  }
}
