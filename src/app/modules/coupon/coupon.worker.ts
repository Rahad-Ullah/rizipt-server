import { Worker } from 'bullmq';
import { redis } from '../../../config/redis';
import { COUPON_QUEUE } from './coupon.queue';
import { CouponServices } from './coupon.service';
import { CouponQueueJob } from './coupon.constants';
import { ElasticSyncCoupon } from './coupon.elastic.sync';

export const initCouponWorker = () => {
  const worker = new Worker(
    COUPON_QUEUE,
    async job => {
      switch (job.name) {
        // coupon expiration
        case CouponQueueJob.UpdateExpiredCoupons:
          console.info('🚀 Starting coupon expiration...');

          const result = await CouponServices.updateExpiredCoupons();

          console.info(
            '✅ Coupon expiration completed: ',
            result.modifiedCount,
          );
          break;

        // coupon migration to elastic
        case CouponQueueJob.MigrateCouponsToElastic:
          console.info('🚀 Starting coupon Elasticsearch migration...');

          await ElasticSyncCoupon.migrateCouponsToElastic();

          console.info('✅ Coupon Elasticsearch migration completed');

          break;

        default:
          throw new Error(`Unknown coupon job: ${job.name}`);
      }
    },
    { connection: redis },
  );

  worker.on('completed', job => {
    console.info(`[BullMQ] Coupon job completed: id-${job.id}`);
  });

  worker.on('failed', (job, err: Error) => {
    console.error(`[BullMQ] Coupon job failed: id-${job?.id}`, err);
  });

  worker.on('error', (err: Error) => {
    console.error('[BullMQ] Coupon worker error:', err);
  });

  return worker;
};
