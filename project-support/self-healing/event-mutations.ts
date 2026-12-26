import type { Page } from '@playwright/test';

export type EventMutation = 'class-only' | 'tag-and-class' | 'nested-layout' | 'semantic-label' | 'distractor' | 'business-defect' | 'banner-structure' | 'product-button-label';

export async function applyEventMutation(page: Page, mutation: EventMutation, context: { originalPrice?: string } = {}): Promise<void> {
  await page.evaluate(({ mutation, originalPrice }) => {
    const card = document.querySelector('.product-card');
    const banner = document.querySelector('.sale-event-banner');
    if (['class-only', 'tag-and-class', 'nested-layout', 'distractor', 'business-defect'].includes(mutation)) {
      if (!card) throw new Error('Event product card missing');
      card.classList.replace('product-card', 'discount-product');
      card.setAttribute('data-self-heal-mutation', mutation);
      const price = card.querySelector('.price');
      const old = price?.querySelector('del');
      if (!price || !old) throw new Error('Event price missing');
      price.classList.replace('price', 'event-pricing');
      if (mutation === 'tag-and-class' || mutation === 'business-defect') {
        const replacement = document.createElement('span');
        replacement.className = 'previous-price';
        replacement.textContent = mutation === 'business-defect' ? '1 ₫' : old.textContent;
        old.replaceWith(replacement);
      } else old.className = 'previous-price';
      if (mutation === 'nested-layout') {
        const wrapper = document.createElement('div');
        wrapper.className = 'price-wrapper';
        price.replaceWith(wrapper);
        wrapper.append(price);
      }
      if (mutation === 'distractor') {
        const outside = document.createElement('span');
        outside.className = 'price distractor';
        outside.textContent = originalPrice ?? old.textContent;
        document.body.append(outside);
      }
      return;
    }
    if (mutation === 'semantic-label') {
      const link = banner?.querySelector('a');
      if (!link) throw new Error('Event link missing');
      link.textContent = 'Khám phá ưu đãi';
      link.setAttribute('data-self-heal-mutation', mutation);
    } else if (mutation === 'banner-structure') {
      if (!banner) throw new Error('Event banner missing');
      banner.setAttribute('class', 'event-hero');
      banner.setAttribute('data-self-heal-mutation', mutation);
    } else if (mutation === 'product-button-label') {
      const button = card?.querySelector('h3 button');
      if (!button) throw new Error('Product button missing');
      button.textContent = 'Xem chi tiết sản phẩm';
      button.setAttribute('data-self-heal-mutation', mutation);
    }
  }, { mutation, originalPrice: context.originalPrice });
}
