import type { ElementHandle, Page } from '@playwright/test';
import type { HealingRequest } from '../types.ts';

const price = '140.000 ₫';
const button = '<a class="event-link" href="#event-b">Xem ưu đãi</a>';
const product = '<article class="product">Áo Basic <strong class="sale-price">140.000 ₫</strong></article>';

export type Scenario = {
  id: string;
  html: string;
  request: Omit<HealingRequest, 'testId'>;
  mutation: 'class' | 'tag' | 'layout' | 'label' | 'delete';
  result: string;
  wrongPrice?: boolean;
  removeScope?: boolean;
};

const priceRequest = {
  action: 'locate', originalLocator: '.product > strong.sale-price',
  intent: 'Tìm giá bán trong thẻ sản phẩm Áo Basic.', scopeLocator: '.product',
} as const;
const linkRequest = {
  action: 'click', originalLocator: '.event-b > .event-link',
  intent: 'Mở chương trình ưu đãi Đông từ banner của chương trình.', expectedText: 'Xem ưu đãi',
  scopeLocator: '.event-b',
} as const;

export const scenarios: Scenario[] = [
  { id: 'class', html: product, request: priceRequest, mutation: 'class', result: price },
  { id: 'tag', html: product, request: priceRequest, mutation: 'tag', result: price },
  { id: 'layout', html: product, request: priceRequest, mutation: 'layout', result: price },
  { id: 'label', html: '<section class="event-b">Ưu đãi Đông' + button + '</section>',
    request: { ...linkRequest, originalLocator: '.event-b > a:text-is("Xem ưu đãi")' }, mutation: 'label', result: '#event-b' },
  { id: 'banners', html: '<section class="event-a">Ưu đãi Thu<a class="event-link" href="#event-a">Xem ưu đãi</a></section><section class="event-b">Ưu đãi Đông' + button + '</section>',
    request: { ...linkRequest, scopeLocator: undefined, expectedRole: 'link' }, mutation: 'class', result: '#event-b' },
  { id: 'distractor', html: '<strong class="sale-price">140.000 ₫</strong>' + product,
    request: { ...priceRequest, scopeLocator: undefined, expectedText: price }, mutation: 'layout', result: price },
  { id: 'business', html: product, request: priceRequest, mutation: 'layout', result: price, wrongPrice: true },
  { id: 'deleted', html: '<article class="product">Áo Basic <del class="old-price">200.000 ₫</del><strong class="sale-price">140.000 ₫</strong></article>',
    request: { ...priceRequest, expectedText: price }, mutation: 'delete', result: price },
];

export async function mutate(page: Page, original: ElementHandle<Element>, scenario: Scenario) {
  const next = await page.evaluateHandle(({ element, mutation, wrongPrice, removedScope }) => {
    if (wrongPrice) element.textContent = '160.000 ₫';
    if (mutation === 'delete') {
      const removed = removedScope ? element.closest(removedScope) : element;
      if (!removed) throw new Error('Missing scope in deletion fixture');
      removed.remove();
      return null;
    }
    if (mutation === 'class') element.className = element.tagName === 'A' ? 'event-cta' : 'deal-price';
    if (mutation === 'tag') {
      const replacement = document.createElement('span');
      replacement.className = element.className;
      replacement.textContent = element.textContent;
      element.replaceWith(replacement);
      return replacement;
    }
    if (mutation === 'layout') {
      const wrapper = document.createElement('div');
      wrapper.className = 'product-summary';
      element.replaceWith(wrapper);
      wrapper.append(element);
    }
    if (mutation === 'label') element.textContent = 'Khám phá ưu đãi';
    return element;
  }, { element: original, mutation: scenario.mutation, wrongPrice: scenario.wrongPrice,
    removedScope: scenario.removeScope ? scenario.request.scopeLocator : undefined });
  return next;
}
