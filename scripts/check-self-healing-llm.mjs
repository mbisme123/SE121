import { loadSelfHealingConfig } from '../project-support/self-healing/config.ts';
import { OpenAiCompatibleLlmClient } from '../project-support/self-healing/llm-client.ts';

try {
  const config = loadSelfHealingConfig({ ...process.env, SELF_HEALING_MODE: 'heal' });
  const started = Date.now();
  const decision = await new OpenAiCompatibleLlmClient({ baseUrl: config.baseUrl, apiKey: config.apiKey, model: config.model, timeoutMs: config.timeoutMs }).decide({
    intent: 'Chọn nút gửi biểu mẫu', action: 'click', candidates: [
      { id: 'sh-1', tag: 'button', text: 'Gửi', role: '', label: '', attributes: {}, ancestors: [] },
      { id: 'sh-2', tag: 'button', text: 'Hủy', role: '', label: '', attributes: {}, ancestors: [] },
    ],
  });
  if (decision.candidateId !== 'sh-1') throw new Error('LLM selected the wrong candidate');
  console.log(`LLM connection: PASS; host=${new URL(config.baseUrl).host}; model=${config.model}; latencyMs=${Date.now() - started}`);
} catch (error) {
  console.error(`LLM connection: FAIL; ${error instanceof Error ? error.message : 'Unknown error'}`);
  process.exitCode = 1;
}
