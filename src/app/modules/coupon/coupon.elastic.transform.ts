import { ICoupon } from './coupon.interface';

// -------------- transform coupon for elastic --------------
export const transformCouponForElastic = (coupon: ICoupon) => ({
  mongoId: coupon._id.toString(),
  uid: coupon.uid,
  title: coupon.title,
  description: coupon.description,
  code: coupon.code,
  discountPercentage: coupon.discountPercentage,
  startsAt: coupon.startsAt,
  expiresAt: coupon.expiresAt,
  status: coupon.status,
  isDeleted: coupon.isDeleted,
  createdAt: coupon.createdAt,
});
