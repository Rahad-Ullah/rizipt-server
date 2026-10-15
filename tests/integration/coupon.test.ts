import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Merchant } from '../../src/app/modules/merchant/merchant.model';
import { Coupon } from '../../src/app/modules/coupon/coupon.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { CouponStatus } from '../../src/app/modules/coupon/coupon.constants';
import { createTestToken } from '../helpers/auth.helper';
import { elasticSearchMock } from '../mocks/elastic.mock';
import { queueAddSpy } from '../mocks/bullmq.mock';
import { redisMock } from '../mocks/redis.mock';
import { s3SendSpy } from '../mocks/s3.mock';

describe('Coupon Module API Integration Tests', () => {
  let merchantOne: any;
  let merchantTwo: any;
  let regularUser: any;
  let adminUser: any;
  let superAdminUser: any;
  let merchantOneToken: string;
  let merchantTwoToken: string;
  let userToken: string;
  let adminToken: string;
  let superAdminToken: string;

  const validStartsAt = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
  const validExpiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();

  beforeEach(async () => {
    merchantOne = await User.create({
      firstName: 'Merchant',
      lastName: 'One',
      email: 'merchant.one.coupon@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    const merchantProfile = await Merchant.create({
      user: merchantOne._id,
      businessName: 'Gourmet Pizza Co',
      businessType: 'Restaurant',
      address: '100 Pizza Ave, NY',
      phone: { countryCode: '+1', number: '5559876543' },
      isKycVerified: true,
    });

    merchantOne.roleRef = merchantProfile._id;
    await merchantOne.save();

    merchantTwo = await User.create({
      firstName: 'Merchant',
      lastName: 'Two',
      email: 'merchant.two.coupon@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    regularUser = await User.create({
      firstName: 'Standard',
      lastName: 'Customer',
      email: 'user.coupon@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Ops',
      email: 'admin.coupon@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin.coupon@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantOneToken = createTestToken(UserRole.Merchant, merchantOne._id.toString(), merchantOne.email);
    merchantTwoToken = createTestToken(UserRole.Merchant, merchantTwo._id.toString(), merchantTwo.email);
    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('POST /api/v1/coupons/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/coupons/create')
        .send({
          title: 'Spring Discount',
          description: 'Save 20%',
          code: 'SPRING20',
          discountPercentage: 20,
          image: 'https://cdn.example.com/c1.jpg',
          startsAt: validStartsAt,
          expiresAt: validExpiresAt,
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular User or Admin', async () => {
      const res = await request(app)
        .post('/api/v1/coupons/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Spring Discount',
          description: 'Save 20%',
          code: 'SPRING20',
          discountPercentage: 20,
          image: 'https://cdn.example.com/c1.jpg',
          startsAt: validStartsAt,
          expiresAt: validExpiresAt,
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 if validation fails (e.g. discount > 100 or start date after expiry)', async () => {
      const res = await request(app)
        .post('/api/v1/coupons/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          title: 'Invalid Discount',
          description: 'Invalid',
          code: 'INVALID',
          discountPercentage: 150,
          image: 'https://cdn.example.com/c1.jpg',
          startsAt: validExpiresAt,
          expiresAt: validStartsAt,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully create coupon, mark media used in redis, and enqueue sync & notification jobs', async () => {
      const imageUrl = 'https://cdn.example.com/coupon-banner.jpg';

      const res = await request(app)
        .post('/api/v1/coupons/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          title: 'Grand Opening 20% Off',
          description: 'Enjoy 20% off on your first order.',
          code: 'OPEN20',
          discountPercentage: 20,
          image: imageUrl,
          startsAt: validStartsAt,
          expiresAt: validExpiresAt,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.code).toBe('OPEN20');
      expect(res.body.data.createdBy).toBe(merchantOne._id.toString());

      // Check redis zrem called for image
      expect(redisMock.zrem).toHaveBeenCalled();

      // Check bullmq queue had jobs added
      expect(queueAddSpy).toHaveBeenCalled();
    });

    it('should return 409 if coupon code already exists for the same merchant', async () => {
      await Coupon.create({
        title: 'Existing Coupon',
        description: 'Details',
        code: 'DUPLICATE',
        discountPercentage: 10,
        image: 'https://cdn.example.com/c.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        createdBy: merchantOne._id,
      });

      const res = await request(app)
        .post('/api/v1/coupons/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          title: 'Another Coupon',
          description: 'Another',
          code: 'DUPLICATE',
          discountPercentage: 15,
          image: 'https://cdn.example.com/c2.jpg',
          startsAt: validStartsAt,
          expiresAt: validExpiresAt,
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Coupon code already exists');
    });
  });

  describe('PATCH /api/v1/coupons/:id', () => {
    let couponDoc: any;

    beforeEach(async () => {
      couponDoc = await Coupon.create({
        title: 'Editable Coupon',
        description: 'Editable description',
        code: 'EDIT10',
        discountPercentage: 10,
        image: 'https://cdn.example.com/old-coupon.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        createdBy: merchantOne._id,
      });
    });

    it('should return 404 if coupon not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/coupons/${fakeId}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ title: 'New Name' });

      expect(res.status).toBe(404);
    });

    it('should return 409 if updating code to an already existing code of this merchant', async () => {
      await Coupon.create({
        title: 'Other Coupon',
        description: 'Desc',
        code: 'TAKEN20',
        discountPercentage: 20,
        image: 'https://cdn.example.com/other.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        createdBy: merchantOne._id,
      });

      const res = await request(app)
        .patch(`/api/v1/coupons/${couponDoc._id}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ code: 'TAKEN20' });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Coupon code already exists');
    });

    it('should successfully update coupon details and image', async () => {
      const newImageUrl = 'https://cdn.example.com/new-coupon.jpg';

      const res = await request(app)
        .patch(`/api/v1/coupons/${couponDoc._id}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          title: 'Updated 15% Off',
          discountPercentage: 15,
          image: newImageUrl,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.title).toBe('Updated 15% Off');
      expect(res.body.data.discountPercentage).toBe(15);
      expect(res.body.data.image).toBe(newImageUrl);

      expect(redisMock.zrem).toHaveBeenCalled();
      expect(s3SendSpy).toHaveBeenCalled();
      expect(queueAddSpy).toHaveBeenCalled();
    });
  });

  describe('DELETE /api/v1/coupons/:id', () => {
    it('should return 404 if coupon not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .delete(`/api/v1/coupons/${fakeId}`)
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(404);
    });

    it('should soft delete coupon by setting isDeleted to true and enqueue elastic sync', async () => {
      const coupon = await Coupon.create({
        title: 'To Be Deleted',
        description: 'Desc',
        code: 'DEL30',
        discountPercentage: 30,
        image: 'https://cdn.example.com/del.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        createdBy: merchantOne._id,
      });

      const res = await request(app)
        .delete(`/api/v1/coupons/${coupon._id}`)
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const inDb = await Coupon.findById(coupon._id);
      expect(inDb?.isDeleted).toBe(true);
      expect(queueAddSpy).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/coupons/single/:id', () => {
    it('should return 404 if coupon not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .get(`/api/v1/coupons/single/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(404);
    });

    it('should return coupon with populated creator and merchant roleRef', async () => {
      const coupon = await Coupon.create({
        title: 'Single Coupon Detail',
        description: 'Single coupon description',
        code: 'DETAIL50',
        discountPercentage: 50,
        image: 'https://cdn.example.com/single.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        createdBy: merchantOne._id,
      });

      const res = await request(app)
        .get(`/api/v1/coupons/single/${coupon._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data._id).toBe(coupon._id.toString());
      expect(res.body.data.createdBy.email).toBe(merchantOne.email);
      expect(res.body.data.createdBy.roleRef.businessName).toBe('Gourmet Pizza Co');
    });
  });

  describe('GET /api/v1/coupons/my-coupons', () => {
    it('should return only coupons created by the authenticated merchant', async () => {
      await Coupon.create([
        {
          title: 'M1 Coupon A',
          description: 'Desc A',
          code: 'M1A',
          discountPercentage: 10,
          image: 'https://cdn.example.com/1.jpg',
          startsAt: new Date(validStartsAt),
          expiresAt: new Date(validExpiresAt),
          createdBy: merchantOne._id,
        },
        {
          title: 'M1 Coupon B',
          description: 'Desc B',
          code: 'M1B',
          discountPercentage: 15,
          image: 'https://cdn.example.com/2.jpg',
          startsAt: new Date(validStartsAt),
          expiresAt: new Date(validExpiresAt),
          createdBy: merchantOne._id,
        },
        {
          title: 'M2 Coupon C',
          description: 'Desc C',
          code: 'M2C',
          discountPercentage: 20,
          image: 'https://cdn.example.com/3.jpg',
          startsAt: new Date(validStartsAt),
          expiresAt: new Date(validExpiresAt),
          createdBy: merchantTwo._id,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/coupons/my-coupons')
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
    });
  });

  describe('GET /api/v1/coupons/public', () => {
    it('should query elastic search and return matching coupons', async () => {
      const coupon = await Coupon.create({
        title: 'Elastic Search Coupon',
        description: 'Best pizza coupon',
        code: 'PIZZA20',
        discountPercentage: 20,
        image: 'https://cdn.example.com/pizza.jpg',
        startsAt: new Date(validStartsAt),
        expiresAt: new Date(validExpiresAt),
        status: CouponStatus.Active,
        createdBy: merchantOne._id,
      });

      // Mock elastic search returning this coupon's ID
      elasticSearchMock.search.mockResolvedValueOnce({
        hits: {
          total: { value: 1 },
          hits: [{ _id: coupon._id.toString() }],
        },
      });

      const res = await request(app)
        .get('/api/v1/coupons/public?searchTerm=pizza')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]._id).toBe(coupon._id.toString());
      expect(res.body.pagination.total).toBe(1);
    });

    it('should return empty array if elastic search finds no matches', async () => {
      elasticSearchMock.search.mockResolvedValueOnce({
        hits: {
          total: { value: 0 },
          hits: [],
        },
      });

      const res = await request(app)
        .get('/api/v1/coupons/public?searchTerm=nonexistent')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.pagination.total).toBe(0);
      expect(elasticSearchMock.search).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/coupons/all', () => {
    it('should return 403 for regular User or Merchant', async () => {
      const res = await request(app)
        .get('/api/v1/coupons/all')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return all non-deleted coupons for Admin', async () => {
      await Coupon.create([
        {
          title: 'Active Coupon 1',
          description: 'D1',
          code: 'AC1',
          discountPercentage: 10,
          image: 'https://cdn.example.com/ac1.jpg',
          startsAt: new Date(validStartsAt),
          expiresAt: new Date(validExpiresAt),
          createdBy: merchantOne._id,
        },
        {
          title: 'Deleted Coupon',
          description: 'D2',
          code: 'DEL2',
          discountPercentage: 10,
          image: 'https://cdn.example.com/del2.jpg',
          startsAt: new Date(validStartsAt),
          expiresAt: new Date(validExpiresAt),
          isDeleted: true,
          createdBy: merchantOne._id,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/coupons/all')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pagination.total).toBe(1);
    });
  });

  describe('POST /api/v1/coupons/elastic-migration', () => {
    it('should return 403 when called by non-SuperAdmin', async () => {
      const res = await request(app)
        .post('/api/v1/coupons/elastic-migration')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(403);
    });

    it('should trigger elastic migration job when called by SuperAdmin', async () => {
      const res = await request(app)
        .post('/api/v1/coupons/elastic-migration')
        .set('Authorization', `Bearer ${superAdminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('Coupons migration job added to queue successfully');
      expect(queueAddSpy).toHaveBeenCalled();
    });
  });
});
