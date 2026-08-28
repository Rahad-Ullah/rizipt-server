import { elasticSearch } from '../../../config/elastic-search';
import { COUPON_INDEX } from './coupon.elastic.index';
import { transformCouponForElastic } from './coupon.elastic.transform';
import { Coupon } from './coupon.model';

// ------------ sync coupons to elastic ------------
const BATCH_SIZE = 500;

export const syncCouponsToElastic = async (): Promise<void> => {
  const cursor = Coupon.find({
    isDeleted: false,
  })
    .lean()
    .cursor({
      batchSize: BATCH_SIZE,
    });

  let operations: any[] = [];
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

    console.log(
      `[Elastic Sync] Processed: ${processedCount} | Success: ${successCount} | Failed: ${failedCount}`,
    );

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

  console.log(
    `[Elastic Sync Completed] Processed: ${processedCount} | Success: ${successCount} | Failed: ${failedCount}`,
  );
};
