import { elasticSearch } from '../../../config/elastic-search';

export const COUPON_INDEX = 'coupons';

export const setupCouponElasticIndex = async (): Promise<void> => {
  const exists = await elasticSearch.indices.exists({ index: COUPON_INDEX });
  if (!exists) {
    await elasticSearch.indices.create({
      index: COUPON_INDEX,
      mappings: {
        properties: {
          mongoId: { type: 'keyword' },
          uid: { type: 'keyword' },
          title: { type: 'text', analyzer: 'standard' },
          description: { type: 'text', analyzer: 'standard' },
          code: { type: 'keyword' },
          discountPercentage: { type: 'float' },
          startsAt: { type: 'date' },
          expiresAt: { type: 'date' },
          status: { type: 'keyword' },
          isDeleted: { type: 'boolean' },
          createdAt: { type: 'date' },
        },
      },
    });
  }
};
