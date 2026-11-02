import type { SaleEventRepository } from "./backend-contracts.ts";
import { InvalidSaleEventBannerError, SaleEventNotFoundError, type SaleEventInput } from "./sale-events.ts";

type EncodeBanner = (file: File, options: { maxWidth: number; maxHeight: number }) => Promise<Uint8Array | null>;

export function createSaleEventService({ repository, encodeBanner, generateId, clock }: {
  repository: SaleEventRepository;
  encodeBanner: EncodeBanner;
  generateId: () => string;
  clock: () => number;
}) {
  return {
    list(page: number) {
      const now = clock();
      return repository.list(page, now);
    },
    async create(input: SaleEventInput, bannerFile: File) {
      const banner = await encodeBanner(bannerFile, { maxWidth: 1600, maxHeight: 1600 });
      if (!banner) throw new InvalidSaleEventBannerError();
      const now = clock();
      return repository.create(generateId(), input, banner, now, now);
    },
    async replace(id: string, input: SaleEventInput, bannerFile?: File) {
      let banner: Uint8Array | undefined;
      if (bannerFile) {
        const encoded = await encodeBanner(bannerFile, { maxWidth: 1600, maxHeight: 1600 });
        if (!encoded) throw new InvalidSaleEventBannerError();
        banner = encoded;
      }
      const event = await repository.replace(id, input, banner, clock());
      if (!event) throw new SaleEventNotFoundError();
      return event;
    },
    async remove(id: string) {
      if (!await repository.remove(id)) throw new SaleEventNotFoundError();
      return id;
    },
    banner(id: string) { return repository.banner(id); },
  };
}
