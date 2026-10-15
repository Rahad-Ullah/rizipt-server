import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Receipt } from '../../src/app/modules/receipt/receipt.model';
import { Customer } from '../../src/app/modules/customer/customer.model';
import { Coupon } from '../../src/app/modules/coupon/coupon.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { ReceiptStatus } from '../../src/app/modules/receipt/receipt.constants';
import { createTestToken } from '../helpers/auth.helper';

describe('Analytics Module API Integration Tests', () => {
  let regularUser: any;
  let otherUser: any;
  let merchantUser: any;
  let adminUser: any;
  let superAdminUser: any;
  let userToken: string;
  let otherUserToken: string;
  let merchantToken: string;
  let adminToken: string;
  let superAdminToken: string;

  beforeEach(async () => {
    regularUser = await User.create({
      firstName: 'Alice',
      lastName: 'User',
      email: 'alice.analytics@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    otherUser = await User.create({
      firstName: 'Other',
      lastName: 'Customer',
      email: 'other.analytics@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantUser = await User.create({
      firstName: 'Bob',
      lastName: 'Merchant',
      email: 'bob.analytics@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Manager',
      email: 'admin.analytics@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin.analytics@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    otherUserToken = createTestToken(UserRole.User, otherUser._id.toString(), otherUser.email);
    merchantToken = createTestToken(UserRole.Merchant, merchantUser._id.toString(), merchantUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('GET /api/v1/analytics/overview/user', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/analytics/overview/user');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by Merchant or Admin', async () => {
      const resMerchant = await request(app)
        .get('/api/v1/analytics/overview/user')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(resMerchant.status).toBe(403);

      const resAdmin = await request(app)
        .get('/api/v1/analytics/overview/user')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(resAdmin.status).toBe(403);
    });

    it('should return 0 receipts and 0 total amount when user has no receipts', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview/user')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalReceipts).toBe(0);
      expect(res.body.data.totalAmount).toBe(0);
    });

    it('should accurately calculate total receipts and total amount for user, excluding deleted receipts', async () => {
      // Create receipts for regularUser
      await Receipt.create([
        {
          title: 'Grocery Run',
          lineItems: [{ name: 'Milk', price: 5, quantity: 2 }],
          subtotal: 10,
          taxPercentage: 10,
          taxAmount: 1,
          total: 11,
          status: ReceiptStatus.Draft,
          createdBy: regularUser._id,
        },
        {
          title: 'Electronics Store',
          lineItems: [{ name: 'Headphones', price: 80, quantity: 1 }],
          subtotal: 80,
          taxPercentage: 10,
          taxAmount: 8,
          total: 88,
          status: ReceiptStatus.Draft,
          createdBy: regularUser._id,
        },
        {
          title: 'Deleted Receipt',
          lineItems: [{ name: 'Candy', price: 2, quantity: 1 }],
          subtotal: 2,
          taxPercentage: 0,
          taxAmount: 0,
          total: 2,
          status: ReceiptStatus.Draft,
          createdBy: regularUser._id,
          isDeleted: true,
        },
      ]);

      // Create receipt for otherUser (should not count for regularUser)
      await Receipt.create({
        title: 'Other User Receipt',
        lineItems: [{ name: 'Book', price: 20, quantity: 1 }],
        subtotal: 20,
        taxPercentage: 0,
        taxAmount: 0,
        total: 20,
        status: ReceiptStatus.Draft,
        createdBy: otherUser._id,
      });

      const res = await request(app)
        .get('/api/v1/analytics/overview/user')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalReceipts).toBe(2);
      expect(res.body.data.totalAmount).toBe(99); // 11 + 88
    });
  });

  describe('GET /api/v1/analytics/overview/merchant', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/analytics/overview/merchant');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular User or Admin', async () => {
      const resUser = await request(app)
        .get('/api/v1/analytics/overview/merchant')
        .set('Authorization', `Bearer ${userToken}`);

      expect(resUser.status).toBe(403);

      const resAdmin = await request(app)
        .get('/api/v1/analytics/overview/merchant')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(resAdmin.status).toBe(403);
    });

    it('should return 0 when merchant has no receipts or customers', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/overview/merchant')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalReceiptsSent).toBe(0);
      expect(res.body.data.totalAmountSold).toBe(0);
      expect(res.body.data.totalCustomers).toBe(0);
    });

    it('should accurately return receipts sent, amount sold, and customer count for merchant', async () => {
      // Create 2 receipts sent by this merchant
      await Receipt.create([
        {
          title: 'Invoice #101',
          lineItems: [{ name: 'Service A', price: 150, quantity: 1 }],
          subtotal: 150,
          taxPercentage: 10,
          taxAmount: 15,
          total: 165,
          status: ReceiptStatus.Draft,
          createdBy: merchantUser._id,
        },
        {
          title: 'Invoice #102',
          lineItems: [{ name: 'Service B', price: 200, quantity: 1 }],
          subtotal: 200,
          taxPercentage: 10,
          taxAmount: 20,
          total: 220,
          status: ReceiptStatus.Draft,
          createdBy: merchantUser._id,
        },
      ]);

      // Create 2 customers for this merchant
      await Customer.create([
        {
          name: 'Customer One',
          email: 'cus1@example.com',
          merchant: merchantUser._id,
        },
        {
          name: 'Customer Two',
          email: 'cus2@example.com',
          merchant: merchantUser._id,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/analytics/overview/merchant')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.totalReceiptsSent).toBe(2);
      expect(res.body.data.totalAmountSold).toBe(385); // 165 + 220
      expect(res.body.data.totalCustomers).toBe(2);
    });
  });

  describe('GET /api/v1/analytics/overview/admin', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/analytics/overview/admin');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular User or Merchant', async () => {
      const resUser = await request(app)
        .get('/api/v1/analytics/overview/admin')
        .set('Authorization', `Bearer ${userToken}`);

      expect(resUser.status).toBe(403);

      const resMerchant = await request(app)
        .get('/api/v1/analytics/overview/admin')
        .set('Authorization', `Bearer ${merchantToken}`);

      expect(resMerchant.status).toBe(403);
    });

    it('should accurately compute overall system stats for Admin and SuperAdmin', async () => {
      // Create 1 active coupon and 1 expired coupon
      const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24 * 10);
      const pastDate = new Date(Date.now() - 1000 * 60 * 60 * 24 * 10);

      await Coupon.create([
        {
          title: 'Active Deal',
          description: 'Active deal description',
          code: 'ACTIVE10',
          discountPercentage: 10,
          image: 'https://cdn.example.com/act.jpg',
          startsAt: new Date(Date.now() - 1000 * 60 * 60 * 24),
          expiresAt: futureDate,
          createdBy: merchantUser._id,
        },
        {
          title: 'Expired Deal',
          description: 'Expired deal description',
          code: 'EXPIRED20',
          discountPercentage: 20,
          image: 'https://cdn.example.com/exp.jpg',
          startsAt: new Date(Date.now() - 1000 * 60 * 60 * 24 * 30),
          expiresAt: pastDate,
          createdBy: merchantUser._id,
        },
      ]);

      // Create a receipt
      await Receipt.create({
        title: 'Admin View Receipt',
        lineItems: [{ name: 'Item', price: 50, quantity: 1 }],
        subtotal: 50,
        taxPercentage: 0,
        taxAmount: 0,
        total: 50,
        status: ReceiptStatus.Draft,
        createdBy: regularUser._id,
      });

      const res = await request(app)
        .get('/api/v1/analytics/overview/admin')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      // In beforeEach: 2 users (Alice, otherUser)
      expect(res.body.data.totalUsers).toBe(2);
      // In beforeEach: 1 merchant (Bob)
      expect(res.body.data.totalMerchants).toBe(1);
      expect(res.body.data.totalReceipts).toBe(1);
      expect(res.body.data.totalCoupons).toBe(2);
      expect(res.body.data.activeCoupons).toBe(1);
    });
  });

  describe('GET /api/v1/analytics/users-growth', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/analytics/users-growth');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user', async () => {
      const res = await request(app)
        .get('/api/v1/analytics/users-growth')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return 12 months array with proper year and month names', async () => {
      const targetYear = 2026;

      // Seed a user in March 2026 and one in August 2026
      const marchUser = await User.create({
        firstName: 'March',
        lastName: 'User',
        email: 'march.growth@example.com',
        password: 'Password123!',
        role: UserRole.User,
        status: UserStatus.Active,
        isEmailVerified: true,
      });
      await User.collection.updateOne(
        { _id: marchUser._id },
        { $set: { createdAt: new Date('2026-03-15T12:00:00.000Z') } },
      );

      const augustUser = await User.create({
        firstName: 'August',
        lastName: 'User',
        email: 'august.growth@example.com',
        password: 'Password123!',
        role: UserRole.User,
        status: UserStatus.Active,
        isEmailVerified: true,
      });
      await User.collection.updateOne(
        { _id: augustUser._id },
        { $set: { createdAt: new Date('2026-08-20T12:00:00.000Z') } },
      );

      const res = await request(app)
        .get(`/api/v1/analytics/users-growth?year=${targetYear}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(12);

      const marchData = res.body.data.find((m: any) => m.month === 3);
      expect(marchData).toBeDefined();
      expect(marchData.monthName).toBe('Mar');
      expect(marchData.count).toBeGreaterThanOrEqual(1);

      const augustData = res.body.data.find((m: any) => m.month === 8);
      expect(augustData).toBeDefined();
      expect(augustData.monthName).toBe('Aug');
      expect(augustData.count).toBeGreaterThanOrEqual(1);
    });
  });
});
