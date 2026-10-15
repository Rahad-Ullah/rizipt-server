import request from 'supertest';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Merchant } from '../../src/app/modules/merchant/merchant.model';
import { KycStatus } from '../../src/app/modules/merchant/merchant.constants';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';
import { MediaUploadServices } from '../../src/app/modules/mediaUpload/mediaUpload.service';
import { redisMock } from '../mocks/redis.mock';
import { s3SendSpy } from '../mocks/s3.mock';

describe('Merchant Module API Integration Tests', () => {
  let merchantUser: any;
  let adminUser: any;
  let regularUser: any;
  let merchantProfile: any;
  let merchantToken: string;
  let adminToken: string;
  let userToken: string;

  beforeEach(async () => {
    vi.clearAllMocks();

    merchantUser = await User.create({
      firstName: 'Merchant',
      lastName: 'Owner',
      email: 'merchant.owner@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantProfile = await Merchant.create({
      user: merchantUser._id,
      businessName: 'Coffee & Bites',
      businessType: 'Cafe',
      businessDescription: 'Specialty coffee roasters',
      logo: 'https://media.example.com/image/old-logo.png',
      tradeLicense: 'https://media.example.com/doc/old-license.pdf',
      address: '123 Main St, New York',
      kycStatus: KycStatus.Pending,
      isKycVerified: false,
    });

    await User.findByIdAndUpdate(merchantUser._id, {
      roleRef: merchantProfile._id,
    });

    adminUser = await User.create({
      firstName: 'Site',
      lastName: 'Admin',
      email: 'site.admin@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    regularUser = await User.create({
      firstName: 'Customer',
      lastName: 'Person',
      email: 'customer.person@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantToken = createTestToken(
      UserRole.Merchant,
      merchantUser._id.toString(),
      merchantUser.email
    );
    adminToken = createTestToken(
      UserRole.Admin,
      adminUser._id.toString(),
      adminUser.email
    );
    userToken = createTestToken(
      UserRole.User,
      regularUser._id.toString(),
      regularUser.email
    );
  });

  describe('GET /api/v1/merchants/profile', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/v1/merchants/profile');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 403 when called by non-merchant role', async () => {
      const res = await request(app)
        .get('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('should return 404 if merchant profile does not exist for the user', async () => {
      const anotherMerchantUser = await User.create({
        firstName: 'NoProfile',
        lastName: 'Merchant',
        email: 'noprofile@example.com',
        password: 'Password123!',
        role: UserRole.Merchant,
        status: UserStatus.Active,
        isEmailVerified: true,
      });

      const token = createTestToken(
        UserRole.Merchant,
        anotherMerchantUser._id.toString(),
        anotherMerchantUser.email
      );

      const res = await request(app)
        .get('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/Merchant not found/i);
    });

    it('should return 200 and merchant profile for authenticated merchant', async () => {
      const res = await request(app)
        .get('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Merchant retrieved successfully');
      expect(res.body.data.businessName).toBe('Coffee & Bites');
      expect(res.body.data.user.toString()).toBe(merchantUser._id.toString());
    });
  });

  describe('PATCH /api/v1/merchants/profile', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .patch('/api/v1/merchants/profile')
        .send({ businessName: 'New Cafe' });

      expect(res.status).toBe(401);
    });

    it('should return 403 when called by regular user', async () => {
      const res = await request(app)
        .patch('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ businessName: 'New Cafe' });

      expect(res.status).toBe(403);
    });

    it('should update merchant basic details successfully', async () => {
      const res = await request(app)
        .patch('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          businessName: 'Artisan Coffee Roasters',
          businessType: 'Bakery & Cafe',
          address: '456 Broadway, New York',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.businessName).toBe('Artisan Coffee Roasters');
      expect(res.body.data.businessType).toBe('Bakery & Cafe');
      expect(res.body.data.address).toBe('456 Broadway, New York');
    });

    it('should reset kycStatus to Pending and mark media as used when tradeLicense is updated', async () => {
      const markMediaSpy = vi.spyOn(MediaUploadServices, 'markMediaAsUsed');

      const res = await request(app)
        .patch('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          tradeLicense: 'https://media.example.com/doc/new-license.pdf',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.kycStatus).toBe(KycStatus.Pending);
      expect(markMediaSpy).toHaveBeenCalledWith('https://media.example.com/doc/new-license.pdf');
      expect(redisMock.zrem).toHaveBeenCalled();
      expect(s3SendSpy).toHaveBeenCalled();
    });

    it('should mark media as used when logo is updated', async () => {
      const markMediaSpy = vi.spyOn(MediaUploadServices, 'markMediaAsUsed');

      const res = await request(app)
        .patch('/api/v1/merchants/profile')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          logo: 'https://media.example.com/image/brand-new-logo.png',
        });

      expect(res.status).toBe(200);
      expect(markMediaSpy).toHaveBeenCalledWith('https://media.example.com/image/brand-new-logo.png');
      expect(redisMock.zrem).toHaveBeenCalled();
      expect(s3SendSpy).toHaveBeenCalled();
    });
  });

  describe('PATCH /api/v1/merchants/kyc/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${merchantUser._id.toString()}`)
        .send({ kycStatus: KycStatus.Approved });

      expect(res.status).toBe(401);
    });

    it('should return 403 when called by merchant or regular user', async () => {
      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${merchantUser._id.toString()}`)
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({ kycStatus: KycStatus.Approved });

      expect(res.status).toBe(403);
    });

    it('should return 400 when invalid kycStatus is provided', async () => {
      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${merchantUser._id.toString()}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kycStatus: 'INVALID_STATUS' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 404 when merchant does not exist for the user ID', async () => {
      const nonExistentUserId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${nonExistentUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kycStatus: KycStatus.Approved });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/Merchant not found/i);
    });

    it('should approve KYC and set isKycVerified to true', async () => {
      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${merchantUser._id.toString()}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kycStatus: KycStatus.Approved });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.kycStatus).toBe(KycStatus.Approved);
      expect(res.body.data.isKycVerified).toBe(true);

      const dbMerchant = await Merchant.findOne({ user: merchantUser._id });
      expect(dbMerchant?.isKycVerified).toBe(true);
      expect(dbMerchant?.kycStatus).toBe(KycStatus.Approved);
    });

    it('should reject KYC and set isKycVerified to false', async () => {
      const res = await request(app)
        .patch(`/api/v1/merchants/kyc/${merchantUser._id.toString()}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ kycStatus: KycStatus.Rejected });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.kycStatus).toBe(KycStatus.Rejected);
      expect(res.body.data.isKycVerified).toBe(false);
    });
  });

  describe('Merchant Model Statics', () => {
    it('isProfileFulfilled should return false if required profile information is missing', () => {
      expect(Merchant.isProfileFulfilled({} as any)).toBe(false);
      expect(
        Merchant.isProfileFulfilled({
          businessName: 'Cafe',
          businessType: '',
        } as any)
      ).toBe(false);
    });

    it('isProfileFulfilled should return true when business details, contact, and docs are fulfilled', () => {
      const fulfilledMerchant = {
        businessName: 'Cafe Roastery',
        businessType: 'Coffee Shop',
        businessDescription: 'Fine brewed beverages',
        phone: { countryCode: '+1', number: '5551234567' },
        address: '100 Broadway, NY',
        tradeLicense: 'https://media.example.com/doc/license.pdf',
        logo: 'https://media.example.com/image/logo.png',
      };

      expect(Merchant.isProfileFulfilled(fulfilledMerchant as any)).toBe(true);
    });
  });
});
