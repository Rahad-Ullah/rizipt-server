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
      const couponId = job.data.couponId;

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

        // coupon sync to elastic
        case CouponQueueJob.SyncCouponToElastic:
          console.info(`🚀 Starting coupon sync to Elasticsearch: ${couponId}`);

          await ElasticSyncCoupon.syncCouponToElastic(couponId);

          console.info(
            `✅ Coupon sync to Elasticsearch completed: ${couponId}`,
          );

          break;

        // coupon delete from elastic
        case CouponQueueJob.DeleteCouponFromElastic:
          console.info(
            `🚀 Starting coupon delete from Elasticsearch: ${couponId}`,
          );

          await ElasticSyncCoupon.syncCouponToElastic(couponId);

          console.info(
            `✅ Coupon delete from Elasticsearch completed: ${couponId}`,
          );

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
