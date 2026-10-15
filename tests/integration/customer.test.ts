import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Customer } from '../../src/app/modules/customer/customer.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Customer Module API Integration Tests', () => {
  let merchantOneUser: any;
  let merchantTwoUser: any;
  let adminUser: any;
  let regularUser: any;
  let merchantOneToken: string;
  let merchantTwoToken: string;
  let adminToken: string;
  let userToken: string;

  beforeEach(async () => {
    merchantOneUser = await User.create({
      firstName: 'Merchant',
      lastName: 'One',
      email: 'merchant.one@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantTwoUser = await User.create({
      firstName: 'Merchant',
      lastName: 'Two',
      email: 'merchant.two@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Manager',
      email: 'admin.manager@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    regularUser = await User.create({
      firstName: 'Standard',
      lastName: 'Customer',
      email: 'standard.user@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantOneToken = createTestToken(
      UserRole.Merchant,
      merchantOneUser._id.toString(),
      merchantOneUser.email
    );
    merchantTwoToken = createTestToken(
      UserRole.Merchant,
      merchantTwoUser._id.toString(),
      merchantTwoUser.email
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

  describe('POST /api/v1/customers/create', () => {
    const validCustomerPayload = {
      name: 'Emma Watson',
      email: 'emma.watson@example.com',
    };

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/customers/create')
        .send(validCustomerPayload);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 403 when called by non-merchant role', async () => {
      const res = await request(app)
        .post('/api/v1/customers/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send(validCustomerPayload);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when name is missing or email is invalid', async () => {
      const resMissingName = await request(app)
        .post('/api/v1/customers/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ email: 'valid@example.com' });

      expect(resMissingName.status).toBe(400);

      const resBadEmail = await request(app)
        .post('/api/v1/customers/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ name: 'Valid Name', email: 'not-an-email' });

      expect(resBadEmail.status).toBe(400);
    });

    it('should return 409 Conflict when customer with same email already exists', async () => {
      await Customer.create({
        name: 'Existing Customer',
        email: 'duplicate@example.com',
        merchant: merchantOneUser._id,
      });

      const res = await request(app)
        .post('/api/v1/customers/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          name: 'Another Customer',
          email: 'duplicate@example.com',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Email already exists/i);
    });

    it('should create customer successfully and associate with authenticated merchant', async () => {
      const res = await request(app)
        .post('/api/v1/customers/create')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send(validCustomerPayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Customer created successfully');
      expect(res.body.data.name).toBe('Emma Watson');
      expect(res.body.data.email).toBe('emma.watson@example.com');
      expect(res.body.data.merchant.toString()).toBe(merchantOneUser._id.toString());
      expect(res.body.data.isDeleted).toBe(false);

      // Verify in DB
      const dbCustomer = await Customer.findById(res.body.data._id);
      expect(dbCustomer).not.toBeNull();
      expect(dbCustomer?.name).toBe('Emma Watson');
    });
  });

  describe('PATCH /api/v1/customers/:id', () => {
    let targetCustomer: any;

    beforeEach(async () => {
      targetCustomer = await Customer.create({
        name: 'Target Customer',
        email: 'target.customer@example.com',
        merchant: merchantOneUser._id,
      });
    });

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .patch(`/api/v1/customers/${targetCustomer._id.toString()}`)
        .send({ name: 'New Name' });

      expect(res.status).toBe(401);
    });

    it('should return 400 when customer ID format is invalid', async () => {
      const res = await request(app)
        .patch('/api/v1/customers/invalid-id')
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ name: 'New Name' });

      expect(res.status).toBe(400);
    });

    it('should return 404 when customer ID is not found', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .patch(`/api/v1/customers/${nonExistentId}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ name: 'New Name' });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/Customer not found/i);
    });

    it('should return 409 Conflict if updated email is already taken by another customer', async () => {
      await Customer.create({
        name: 'Other Customer',
        email: 'other@example.com',
        merchant: merchantOneUser._id,
      });

      const res = await request(app)
        .patch(`/api/v1/customers/${targetCustomer._id.toString()}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({ email: 'other@example.com' });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Email already exists/i);
    });

    it('should update customer name and email successfully', async () => {
      const res = await request(app)
        .patch(`/api/v1/customers/${targetCustomer._id.toString()}`)
        .set('Authorization', `Bearer ${merchantOneToken}`)
        .send({
          name: 'Updated Customer Name',
          email: 'updated.customer@example.com',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Updated Customer Name');
      expect(res.body.data.email).toBe('updated.customer@example.com');
    });
  });

  describe('DELETE /api/v1/customers/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).delete(`/api/v1/customers/${validId}`);

      expect(res.status).toBe(401);
    });

    it('should return 404 when customer does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .delete(`/api/v1/customers/${nonExistentId}`)
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/Customer not found/i);
    });

    it('should soft delete customer and set isDeleted to true', async () => {
      const customer = await Customer.create({
        name: 'To Delete',
        email: 'delete.me@example.com',
        merchant: merchantOneUser._id,
      });

      const res = await request(app)
        .delete(`/api/v1/customers/${customer._id.toString()}`)
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isDeleted).toBe(true);

      const dbCustomer = await Customer.findById(customer._id);
      expect(dbCustomer?.isDeleted).toBe(true);
    });
  });

  describe('GET /api/v1/customers/my-customers', () => {
    beforeEach(async () => {
      // Merchant One active customers
      await Customer.create([
        {
          name: 'Alpha Customer',
          email: 'alpha@example.com',
          merchant: merchantOneUser._id,
        },
        {
          name: 'Beta Customer',
          email: 'beta@example.com',
          merchant: merchantOneUser._id,
        },
        {
          name: 'Deleted Customer',
          email: 'deleted@example.com',
          merchant: merchantOneUser._id,
          isDeleted: true,
        },
      ]);

      // Merchant Two customer
      await Customer.create({
        name: 'Gamma Customer',
        email: 'gamma@example.com',
        merchant: merchantTwoUser._id,
      });
    });

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/v1/customers/my-customers');

      expect(res.status).toBe(401);
    });

    it('should return 403 when called by regular user', async () => {
      const res = await request(app)
        .get('/api/v1/customers/my-customers')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return only active customers for the authenticated merchant', async () => {
      const res = await request(app)
        .get('/api/v1/customers/my-customers')
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data.map((c: any) => c.name)).toEqual(
        expect.arrayContaining(['Alpha Customer', 'Beta Customer'])
      );
      expect(res.body.pagination).toBeDefined();
    });

    it('should filter customers by search term', async () => {
      const res = await request(app)
        .get('/api/v1/customers/my-customers?searchTerm=Alpha')
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].name).toBe('Alpha Customer');
    });

    it('should support pagination limit and page', async () => {
      const res = await request(app)
        .get('/api/v1/customers/my-customers?page=1&limit=1')
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pagination.limit).toBe(1);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.total).toBe(2);
    });
  });

  describe('GET /api/v1/customers/all', () => {
    beforeEach(async () => {
      await Customer.create([
        {
          name: 'Customer 1',
          email: 'c1@example.com',
          merchant: merchantOneUser._id,
        },
        {
          name: 'Customer 2',
          email: 'c2@example.com',
          merchant: merchantTwoUser._id,
        },
      ]);
    });

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/v1/customers/all');

      expect(res.status).toBe(401);
    });

    it('should return 403 when called by merchant or regular user', async () => {
      const resMerchant = await request(app)
        .get('/api/v1/customers/all')
        .set('Authorization', `Bearer ${merchantOneToken}`);

      expect(resMerchant.status).toBe(403);

      const resUser = await request(app)
        .get('/api/v1/customers/all')
        .set('Authorization', `Bearer ${userToken}`);

      expect(resUser.status).toBe(403);
    });

    it('should return all customers across all merchants for admin', async () => {
      const res = await request(app)
        .get('/api/v1/customers/all')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Customers retrieved successfully');
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
      expect(res.body.pagination).toBeDefined();
    });
  });
});
