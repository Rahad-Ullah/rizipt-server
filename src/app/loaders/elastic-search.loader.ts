import { setupCouponElasticIndex } from '../modules/coupon/coupon.elastic.index';

export const initElasticSearchIndices = async () => {
  try {
    await setupCouponElasticIndex();
    console.log('✅ Elastic search indices setup successfully');
  } catch (error) {
    console.error('❌ Error setting up elastic search indices: ', error);
  }
};
