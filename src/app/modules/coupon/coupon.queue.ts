import { Queue } from 'bullmq';
import { redis } from '../../../config/redis';
import { CouponQueueJob } from './coupon.constants';

export const COUPON_QUEUE = 'coupon-queue';

export const couponQueue = new Queue(COUPON_QUEUE, {
  connection: redis,
  defaultJobOptions: {
    removeOnComplete: {
      count: 100,
      age: 24 * 3600, // Keep logs for 24 hours
    },
    removeOnFail: {
      count: 500,
      age: 7 * 24 * 3600, // Keep logs for 7 days
    },
  },
});

export const scheduleCouponExpirationJob = async () => {
  await couponQueue.add(CouponQueueJob.UpdateExpiredCoupons, {}, {
    repeat: {
      pattern: '0 0 * * *', // Runs daily at midnight
    },
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: {
      count: 10,
      age: 24 * 3600,
    },
    removeOnFail: {
      count: 50,
      age: 7 * 24 * 3600,
    },
  } as any);
};

export const addCouponElasticMigrationJob = async () => {
  await couponQueue.add(
    CouponQueueJob.MigrateCouponsToElastic,
    {},
    {
      attempts: 3,

      backoff: {
        type: 'exponential',
        delay: 5000,
      },
      removeOnComplete: {
        count: 10,
        age: 24 * 3600,
      },
      removeOnFail: {
        count: 50,
        age: 7 * 24 * 3600,
      },
    },
  );
};

export const CouponQueue = {
  scheduleCouponExpirationJob,
  addCouponElasticMigrationJob,
};
