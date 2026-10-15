import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Merchant } from '../../src/app/modules/merchant/merchant.model';
import { Coupon } from '../../src/app/modules/coupon/coupon.model';
import { Redeem } from '../../src/app/modules/redeem/redeem.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Redeem Module API Integration Tests', () => {
  let regularUser: any;
  let otherUser: any;
  let merchantUser: any;
  let adminUser: any;
  let userToken: string;
  let otherUserToken: string;
  let merchantToken: string;
  let adminToken: string;
  let activeCoupon: any;

  beforeEach(async () => {
    regularUser = await User.create({
      firstName: 'Jane',
      lastName: 'User',
      email: 'jane.redeem@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    otherUser = await User.create({
      firstName: 'Tom',
      lastName: 'User',
      email: 'tom.redeem@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantUser = await User.create({
      firstName: 'Merchant',
      lastName: 'RedeemOwner',
      email: 'merchant.redeem@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    const merchantProfile = await Merchant.create({
      user: merchantUser._id,
      businessName: 'Coffee Hub',
      businessType: 'Cafe',
      address: '789 Latte Way, Seattle, WA',
      phone: { countryCode: '+1', number: '5554321098' },
      isKycVerified: true,
    });

    merchantUser.roleRef = merchantProfile._id;
    await merchantUser.save();

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Controller',
      email: 'admin.redeem@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    activeCoupon = await Coupon.create({
      title: 'Free Coffee Discount',
      description: 'Get 100% discount on coffee',
      code: 'FREECOFFEE',
      discountPercentage: 100,
      image: 'https://cdn.example.com/freecoffee.jpg',
      startsAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
      expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
      redeemCount: 0,
      createdBy: merchantUser._id,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    otherUserToken = createTestToken(UserRole.User, otherUser._id.toString(), otherUser.email);
    merchantToken = createTestToken(UserRole.Merchant, merchantUser._id.toString(), merchantUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
  });

  describe('POST /api/v1/redeems/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/redeems/create')
        .send({ coupon: activeCoupon._id.toString() });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by a Merchant or Admin', async () => {
      const res = await request(app)
        .post('/api/v1/redeems/create')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({ coupon: activeCoupon._id.toString() });

      expect(res.status).toBe(403);
    });

    it('should return 400 if coupon ID format is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/redeems/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ coupon: 'invalid-id' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 404 if coupon does not exist', async () => {
      const fakeCouponId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .post('/api/v1/redeems/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ coupon: fakeCouponId });

      expect(res.status).toBe(404);
      expect(res.body.message).toContain('Coupon not found');
    });

    it('should successfully create redeem record and increment coupon redeemCount', async () => {
      const res = await request(app)
        .post('/api/v1/redeems/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ coupon: activeCoupon._id.toString() });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.coupon).toBe(activeCoupon._id.toString());
      expect(res.body.data.user).toBe(regularUser._id.toString());

      // Verify redeemCount was incremented in Coupon
      const updatedCoupon = await Coupon.findById(activeCoupon._id);
      expect(updatedCoupon?.redeemCount).toBe(1);
    });
  });

  describe('GET /api/v1/redeems/my-redeems', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/redeems/my-redeems');
      expect(res.status).toBe(401);
    });

    it('should return 403 if called by Merchant', async () => {
      const res = await request(app)
        .get('/api/v1/redeems/my-redeems')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(res.status).toBe(403);
    });

    it('should return only redeems belonging to the authenticated user', async () => {
      await Redeem.create([
        { user: regularUser._id, coupon: activeCoupon._id },
        { user: otherUser._id, coupon: activeCoupon._id },
      ]);

      const res = await request(app)
        .get('/api/v1/redeems/my-redeems')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].user).toBe(regularUser._id.toString());
      expect(res.body.data[0].coupon._id).toBe(activeCoupon._id.toString());
      expect(res.body.pagination.total).toBe(1);
    });

    it('should filter redeems by searchTerm matching coupon title or code', async () => {
      const anotherCoupon = await Coupon.create({
        title: 'Donut Special Discount',
        description: 'Free donut',
        code: 'DONUT50',
        discountPercentage: 50,
        image: 'https://cdn.example.com/donut.jpg',
        startsAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
        createdBy: merchantUser._id,
      });

      await Redeem.create([
        { user: regularUser._id, coupon: activeCoupon._id },
        { user: regularUser._id, coupon: anotherCoupon._id },
      ]);

      const res = await request(app)
        .get('/api/v1/redeems/my-redeems?searchTerm=DONUT')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].coupon.code).toBe('DONUT50');
    });
  });

  describe('GET /api/v1/redeems/all', () => {
    it('should return 403 when called by regular User or Merchant', async () => {
      const res = await request(app)
        .get('/api/v1/redeems/all')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return all redeems with nested populated coupon, merchant, and user for Admin', async () => {
      await Redeem.create([
        { user: regularUser._id, coupon: activeCoupon._id },
        { user: otherUser._id, coupon: activeCoupon._id },
      ]);

      const res = await request(app)
        .get('/api/v1/redeems/all')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.data[0].coupon.createdBy.roleRef.businessName).toBe('Coffee Hub');
      expect(res.body.data[0].user.email).toBeDefined();
    });

    it('should filter all redeems by searchTerm', async () => {
      const teaCoupon = await Coupon.create({
        title: 'Herbal Tea Promo',
        description: 'Herbal tea',
        code: 'TEA10',
        discountPercentage: 10,
        image: 'https://cdn.example.com/tea.jpg',
        startsAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
        createdBy: merchantUser._id,
      });

      await Redeem.create([
        { user: regularUser._id, coupon: activeCoupon._id },
        { user: otherUser._id, coupon: teaCoupon._id },
      ]);

      const res = await request(app)
        .get('/api/v1/redeems/all?searchTerm=Herbal')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].coupon.title).toBe('Herbal Tea Promo');
    });
  });
});
