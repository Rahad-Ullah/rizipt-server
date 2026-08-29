export enum CouponStatus {
  Active = 'active',
  Expired = 'expired',
}

export enum CouponQueueJob {
  UpdateExpiredCoupons = 'update-expired-coupons',
  MigrateCouponsToElastic = 'migrate-coupons-to-elastic',
  SyncCouponToElastic = 'sync-coupon-to-elastic',
  DeleteCouponFromElastic = 'delete-coupon-from-elastic',
}
