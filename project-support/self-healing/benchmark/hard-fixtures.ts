import type { Scenario } from './fixtures.ts';

const price = '140.000 ₫';
const card = (kind: string, name: string) =>
  '<article class="product-card ' + kind + '"><h2>' + name +
  '</h2><strong class="sale-price">' + price + '</strong></article>';

const products = [
  ['sku-12', 'Áo Basic dài tay'],
  ['sku-14', 'Áo Basic cổ tròn'],
  ['sku-15', 'Áo Basic cổ V'],
  ['sku-18', 'Áo Basic tay lỡ'],
] as const;
const productList = products.map(([kind, name]) => card(kind, name)).join('');
const priceInput = {
  action: 'locate', originalLocator: '.sku-14 > strong.sale-price',
  intent: 'Đọc giá bán của Áo Basic cổ tròn trong danh sách sản phẩm.',
} as const;
const banner = (kind: string, title: string, destination: string) =>
  '<section class="event-banner ' + kind + '"><h2>' + title +
  '</h2><a class="event-link" href="#' + destination + '">Xem ưu đãi</a></section>';

export const hardScenarios: Scenario[] = [
  { id: 'equal-prices', html: productList, request: { ...priceInput, expectedText: price },
    result: price, mutation: 'layout' },
  { id: 'similar-banners',
    html: banner('event-women-new', 'Ưu đãi Hè · Nữ · Hàng mới', 'new') +
      banner('event-women-sale', 'Ưu đãi Hè · Nữ · Hàng giảm giá', 'women-sale') +
      banner('event-men-sale', 'Ưu đãi Hè · Nam · Hàng giảm giá', 'men-sale'),
    request: { action: 'click', originalLocator: '.event-women-sale > a.event-link',
      intent: 'Mở ưu đãi Hè cho hàng giảm giá của Nữ.', expectedText: 'Xem ưu đãi', expectedRole: 'link' },
    result: '#women-sale', mutation: 'class' },
  { id: 'deleted-with-noise', html: productList,
    request: { ...priceInput, scopeLocator: '.sku-14', expectedText: price },
    result: price, mutation: 'delete', removeScope: true },
  { id: 'bad-price-with-noise', html: productList, request: priceInput,
    result: price, mutation: 'layout', wrongPrice: true },
];
