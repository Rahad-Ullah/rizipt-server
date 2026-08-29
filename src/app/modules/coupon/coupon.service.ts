import { StatusCodes } from 'http-status-codes';
import ApiError from '../../../errors/ApiError';
import deleteS3File from '../../../shared/deleteS3File';
import { ICoupon } from './coupon.interface';
import { Coupon } from './coupon.model';
import QueryBuilder from '../../builder/QueryBuilder';
import { MediaUploadServices } from '../mediaUpload/mediaUpload.service';
import { NotificationQueue } from '../notification/notification.queue';
import { UserRole } from '../user/user.constant';
import { NotificationType } from '../notification/notification.constant';
import { CouponStatus } from './coupon.constants';
import { elasticSearch } from '../../../config/elastic-search';
import { COUPON_INDEX } from './coupon.elastic.index';
import { CouponQueue } from './coupon.queue';

// -------------- create coupon service ------------------
export const createCouponService = async (
  payload: ICoupon,
): Promise<ICoupon> => {
  // check if coupon code already exists
  const existingCoupon = await Coupon.exists({
    code: payload.code,
    createdBy: payload.createdBy,
  });
  if (existingCoupon) {
    throw new ApiError(
      StatusCodes.CONFLICT,
      'Coupon code already exists. Please choose a different code.',
    );
  }

  // create new coupon
  const result = await Coupon.create(payload);

  // mark new file as used
  if (payload.image) {
    await MediaUploadServices.markMediaAsUsed(payload.image);
  }

  // sync coupon to elastic job
  await CouponQueue.syncCouponToElastic(result._id.toString());

  // send notification to users
  await NotificationQueue.broadcastToAllUsers(
    { role: UserRole.User },
    {
      type: NotificationType.CouponCreated,
      title: 'New Coupon Published',
      message: 'A new offer coupon has been published.',
      referenceId: result._id.toString(),
    },
  );

  return result;
};

// ------------- update coupon service ----------------
export const updateCouponService = async (
  couponId: string,
  payload: Partial<ICoupon>,
): Promise<ICoupon | null> => {
  // check if coupon exists
  const existingCoupon = await Coupon.findById(couponId);
  if (!existingCoupon) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Coupon not found');
  }

  // check if coupon code is being updated and if it already exists
  if (payload.code && payload.code !== existingCoupon.code) {
    const codeExists = await Coupon.exists({
      code: payload.code,
      _id: { $ne: couponId },
      createdBy: existingCoupon.createdBy,
    });
    if (codeExists) {
      throw new ApiError(
        StatusCodes.CONFLICT,
        'Coupon code already exists. Please choose a different code.',
      );
    }
  }

  // update coupon
  const updatedCoupon = await Coupon.findByIdAndUpdate(couponId, payload, {
    new: true,
  });

  // delete old file and mark new file
  if (payload.image) {
    await MediaUploadServices.markMediaAsUsed(payload.image);
    if (existingCoupon.image && existingCoupon.image !== payload.image) {
      await deleteS3File(existingCoupon.image);
    }
  }

  // sync coupon to elastic job
  await CouponQueue.syncCouponToElastic(couponId);

  return updatedCoupon;
};

// ------------ update expired coupons service ----------------
export const updateExpiredCoupons = async () => {
  const result = await Coupon.updateMany(
    { expiresAt: { $lt: new Date() }, status: CouponStatus.Active },
    {
      status: CouponStatus.Expired,
    },
  );

  return result;
};

// ------------ delete coupon service ----------------
export const deleteCouponService = async (
  couponId: string,
): Promise<ICoupon | null> => {
  const deletedCoupon = await Coupon.findByIdAndUpdate(
    couponId,
    { isDeleted: true },
    { new: true },
  );

  if (!deletedCoupon) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Coupon not found');
  }

  // sync coupon to elastic job
  await CouponQueue.syncCouponToElastic(couponId);

  return deletedCoupon;
};

// ---------------- get single coupon service ----------------
export const getSingleCouponService = async (
  couponId: string,
): Promise<ICoupon | null> => {
  const coupon = await Coupon.findById(couponId).populate({
    path: 'createdBy',
    select: 'firstName lastName email role image roleRef',
    populate: {
      path: 'roleRef',
    },
  });

  if (!coupon) {
    throw new ApiError(StatusCodes.NOT_FOUND, 'Coupon not found');
  }

  return coupon;
};

// ---------------- get by user id service ----------------
export const getCouponsByUserIdService = async (
  userId: string,
  query: Record<string, unknown>,
): Promise<{ data: ICoupon[]; pagination: any }> => {
  const couponQuery = new QueryBuilder(
    Coupon.find({ createdBy: userId, isDeleted: false }),
    query,
  )
    .search(['title', 'description', 'code'])
    .filter([])
    .paginate()
    .sort()
    .fields();

  const [data, pagination] = await Promise.all([
    couponQuery.modelQuery,
    couponQuery.getPaginationInfo(),
  ]);

  return { data, pagination };
};

// ----------------- get public coupons service ----------------
const getPublicCouponsService = async (
  query: Record<string, unknown>,
): Promise<{ data: ICoupon[]; pagination: any }> => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.max(Number(query.limit) || 10, 1);

  const from = (page - 1) * limit;

  const searchTerm =
    typeof query.searchTerm === 'string' ? query.searchTerm : undefined;

  const must: any[] = [];

  if (searchTerm) {
    must.push({
      multi_match: {
        query: searchTerm,
        fields: ['title^3', 'description', 'code^2'],
        fuzziness: 'AUTO',
      },
    });
  }

  const response = await elasticSearch.search({
    index: COUPON_INDEX,
    from,
    size: limit,
    track_total_hits: true,

    query: {
      bool: {
        must,
        filter: [
          {
            term: {
              isDeleted: false,
            },
          },
          {
            term: {
              status: CouponStatus.Active,
            },
          },
          {
            range: {
              startsAt: {
                lte: new Date().toISOString(),
              },
            },
          },
          {
            range: {
              expiresAt: {
                gte: new Date().toISOString(),
              },
            },
          },
        ],
      },
    },

    sort: [
      {
        createdAt: {
          order: 'desc',
        },
      },
    ],
  });

  const couponIds = response.hits.hits.map((hit: any) => hit._id);

  const total =
    typeof response.hits.total === 'number'
      ? response.hits.total
      : (response.hits.total?.value ?? 0);

  if (!couponIds.length) {
    return {
      data: [],
      pagination: {
        page,
        limit,
        total,
        totalPage: Math.ceil(total / limit),
      },
    };
  }

  const coupons = await Coupon.find({
    _id: {
      $in: couponIds,
    },
  }).populate({
    path: 'createdBy',
    populate: {
      path: 'roleRef',
      select:
        'businessName businessType logo tradeLicense address kycStatus isKycVerified',
    },
  });

  const couponMap = new Map(
    coupons.map(coupon => [coupon._id.toString(), coupon]),
  );

  const orderedCoupons = couponIds.map(id => couponMap.get(id)).filter(Boolean);

  return {
    data: orderedCoupons as ICoupon[],
    pagination: {
      page,
      limit,
      total,
      totalPage: Math.ceil(total / limit),
    },
  };
};

// ----------------- get all coupons service ----------------
export const getAllCouponsService = async (
  query: Record<string, unknown>,
): Promise<{ data: ICoupon[]; pagination: any }> => {
  const couponQuery = new QueryBuilder(Coupon.find({ isDeleted: false }), query)
    .search(['title', 'description', 'code'])
    .filter([])
    .paginate()
    .sort()
    .fields();

  const [data, pagination] = await Promise.all([
    couponQuery.modelQuery.populate({
      path: 'createdBy',
      populate: {
        path: 'roleRef',
        select:
          'businessName businessType logo tradeLicense address kycStatus isKycVerified',
      },
    }),
    couponQuery.getPaginationInfo(),
  ]);

  return { data, pagination };
};

export const CouponServices = {
  createCouponService,
  updateCouponService,
  updateExpiredCoupons,
  deleteCouponService,
  getSingleCouponService,
  getCouponsByUserIdService,
  getPublicCouponsService,
  getAllCouponsService,
};
