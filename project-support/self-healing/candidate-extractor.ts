import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type { CandidateExtraction, HealingRequest } from './types.ts';

const marker = 'data-self-heal-candidate';

export async function extractCandidates(page: Page, request: HealingRequest): Promise<CandidateExtraction> {
  const prefix = `sh-${randomUUID()}-`;
  return page.evaluate(({ request, prefix, marker }) => {
    const selectedScope = request.scopeLocator ? document.querySelector(request.scopeLocator) : document.body;
    const scopeFallback = Boolean(request.scopeLocator && !selectedScope);
    const selector = 'button,a,input,select,textarea,del,strong,[role],[aria-label],[data-testid],[class*="price" i],[class*="sale" i],[class*="event" i]';
    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.display !== 'none' && style.visibility === 'visible';
    };
    const nodes = [...(selectedScope ?? document.body).querySelectorAll(selector)].filter(element => visible(element) && !element.hasAttribute(marker) && !(element instanceof HTMLInputElement && element.type.toLowerCase() === 'password'));
    const ranked = nodes.map((element, index) => {
      const text = normalize((element as HTMLElement).innerText ?? '').slice(0, 120);
      return { element, text, index, score: (request.expectedText && text.includes(normalize(request.expectedText)) ? 2 : 0) + (selectedScope?.contains(element) ? 1 : 0) };
    }).sort((a, b) => b.score - a.score || a.index - b.index);
    const matching = request.expectedText ? ranked.filter(item => item.score >= 2) : [];
    const selected = (matching.length ? matching : ranked).slice(0, request.expectedText ? 12 : 30);
    const candidates = selected.map(({ element, text }, index) => {
      const id = `${prefix}${index + 1}`;
      element.setAttribute(marker, id);
      const attributes: Record<string, string> = {};
      for (const name of ['id', 'class', 'role', 'aria-label', 'name', 'type', 'placeholder', 'data-testid']) {
        const value = element.getAttribute(name);
        if (value) attributes[name] = normalize(value).slice(0, 120);
      }
      const href = element.getAttribute('href');
      if (href) {
        try { const url = new URL(href, location.href); if (url.protocol === 'http:' || url.protocol === 'https:') attributes.href = url.pathname.slice(0, 120); } catch { /* Ignore invalid URLs. */ }
      }
      const ancestors: string[] = [];
      for (let parent = element.parentElement, depth = 0; parent && depth < 3; parent = parent.parentElement, depth++) ancestors.push(`${parent.tagName.toLowerCase()}.${[...parent.classList].slice(0, 3).join('.')}`.slice(0, 80));
      return { id, tag: element.tagName.toLowerCase(), text, role: attributes.role ?? '', label: attributes['aria-label'] ?? '', attributes, ancestors };
    });
    return { candidates, scopeFallback, markerIds: candidates.map(candidate => candidate.id) };
  }, { request, prefix, marker });
}

export async function clearCandidateMarkers(page: Page, extraction: CandidateExtraction): Promise<void> {
  await page.locator(`[${marker}]`).evaluateAll((elements, ids) => {
    const owned = new Set(ids);
    for (const element of elements) if (owned.has(element.getAttribute('data-self-heal-candidate') ?? '')) element.removeAttribute('data-self-heal-candidate');
  }, extraction.markerIds);
}
