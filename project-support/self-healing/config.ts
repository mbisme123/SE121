import type { SelfHealingConfig } from './types.ts';

export function loadSelfHealingConfig(env: NodeJS.ProcessEnv): SelfHealingConfig {
  const mode = env.SELF_HEALING_MODE ?? 'off';
  if (mode !== 'off' && mode !== 'observe' && mode !== 'heal') throw new Error('Invalid SELF_HEALING_MODE');
  const confidenceText = env.SELF_HEALING_CONFIDENCE ?? '0.80';
  const confidence = Number(confidenceText);
  if (!confidenceText.trim() || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error('Invalid SELF_HEALING_CONFIDENCE');
  const timeoutText = env.SELF_HEALING_LLM_TIMEOUT_MS ?? '15000';
  const timeoutMs = Number(timeoutText);
  if (!timeoutText.trim() || !Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid SELF_HEALING_LLM_TIMEOUT_MS');
  const config: SelfHealingConfig = { mode, confidence, timeoutMs };
  if (mode === 'off') return config;
  const baseUrl = env.SELF_HEALING_LLM_BASE_URL?.trim();
  const model = env.SELF_HEALING_LLM_MODEL?.trim();
  const apiKey = env.SELF_HEALING_LLM_API_KEY?.trim();
  if (!baseUrl || !model || !apiKey) throw new Error('SELF_HEALING_LLM_BASE_URL, SELF_HEALING_LLM_MODEL and SELF_HEALING_LLM_API_KEY are required');
  let url: URL;
  try { url = new URL(baseUrl); } catch { throw new Error('Invalid SELF_HEALING_LLM_BASE_URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('SELF_HEALING_LLM_BASE_URL must be an HTTPS URL without credentials, query or fragment');
  config.baseUrl = url.toString().replace(/\/+$/, '');
  config.model = model;
  Object.defineProperty(config, 'apiKey', { value: apiKey, enumerable: false });
  return config;
}
