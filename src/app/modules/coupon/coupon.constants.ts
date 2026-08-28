export enum CouponStatus {
  Active = 'active',
  Expired = 'expired',
}

export enum CouponQueueJob {
  UpdateExpiredCoupons = 'update-expired-coupons',
  MigrateCouponsToElastic = 'migrate-coupons-to-elastic',
}
