import { elasticSearch } from '../../../config/elastic-search';
import { COUPON_INDEX } from './coupon.elastic.index';
import { transformCouponForElastic } from './coupon.elastic.transform';
import { ICoupon } from './coupon.interface';
import { Coupon } from './coupon.model';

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

// ------------ migrate coupons to elastic ------------
const BATCH_SIZE = 500;

export const migrateCouponsToElastic = async () => {
  const cursor = Coupon.find({
    isDeleted: false,
  })
    .lean()
    .cursor({
      batchSize: BATCH_SIZE,
    });

  let operations: any[] = [];
  let batchCount = 0;
  let processedCount = 0;
  let successCount = 0;
  let failedCount = 0;

  const processBatch = async (): Promise<void> => {
    if (!operations.length) return;

    const currentBatchSize = operations.length / 2;

    const response = await elasticSearch.bulk({
      operations,
    });

    processedCount += currentBatchSize;

    for (const item of response.items) {
      const result = item.index;

      if (result?.error) {
        failedCount++;

        console.error(`Failed to index coupon ${result._id}:`, result.error);
      } else {
        successCount++;
      }
    }

    console.info(
      `[Elastic Migration] Batch ${batchCount} | Processed: ${currentBatchSize} | Success: ${successCount} | Failed: ${failedCount}`,
    );

    batchCount++;

    operations = [];
  };

  for await (const coupon of cursor) {
    operations.push(
      {
        index: {
          _index: COUPON_INDEX,
          _id: coupon._id.toString(),
        },
      },
      transformCouponForElastic(coupon),
    );

    if (operations.length >= BATCH_SIZE * 2) {
      await processBatch();
    }
  }

  await processBatch();

  await elasticSearch.indices.refresh({
    index: COUPON_INDEX,
  });

  await cursor.close();

  console.info(
    `[Elastic Migration Completed] Processed: ${processedCount} | Success: ${successCount} | Failed: ${failedCount}`,
  );

  return { batchCount, processedCount, successCount, failedCount };
};

export const ElasticSyncCoupon = {
  indexCouponInElastic,
  updateCouponInElastic,
  deleteCouponInElastic,
  migrateCouponsToElastic,
};
