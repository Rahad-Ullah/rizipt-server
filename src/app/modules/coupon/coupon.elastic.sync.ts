import { elasticSearch } from '../../../config/elastic-search';
import { COUPON_INDEX } from './coupon.elastic.index';
import { transformCouponForElastic } from './coupon.elastic.transform';
import { ICoupon } from './coupon.interface';

// ------------ index coupon in elastic ------------
export const indexCouponInElastic = async (coupon: ICoupon): Promise<void> => {
  await elasticSearch.index({
    index: COUPON_INDEX,
    id: coupon._id.toString(),
    document: transformCouponForElastic(coupon),
  });
};

// ------------ update coupon in elastic ------------
export const updateCouponInElastic = async (coupon: ICoupon): Promise<void> => {
  await elasticSearch.update({
    index: COUPON_INDEX,
    id: coupon._id.toString(),
    doc: transformCouponForElastic(coupon),
  });
};

// ------------ delete coupon in elastic ------------
export const deleteCouponInElastic = async (
  couponId: string,
): Promise<void> => {
  await elasticSearch.delete({
    index: COUPON_INDEX,
    id: couponId,
  });
};