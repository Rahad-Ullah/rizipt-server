import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Support } from '../../src/app/modules/support/support.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { SupportStatus, SupportType } from '../../src/app/modules/support/support.constants';
import { createTestToken } from '../helpers/auth.helper';

describe('Support Module API Integration Tests', () => {
  let regularUser: any;
  let merchantUser: any;
  let adminUser: any;
  let superAdminUser: any;
  let userToken: string;
  let merchantToken: string;
  let adminToken: string;
  let superAdminToken: string;

  beforeEach(async () => {
    regularUser = await User.create({
      firstName: 'Alice',
      lastName: 'Smith',
      email: 'alice.support@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantUser = await User.create({
      firstName: 'Bob',
      lastName: 'Merchant',
      email: 'bob.support@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Support',
      lastName: 'Admin',
      email: 'admin.support@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Head',
      lastName: 'SuperAdmin',
      email: 'superadmin.support@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    merchantToken = createTestToken(UserRole.Merchant, merchantUser._id.toString(), merchantUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('POST /api/v1/supports/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .send({
          type: SupportType.GeneralInquiry,
          title: 'Question about app',
          message: 'I have a question about how receipt scanning works.',
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by Admin or SuperAdmin', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: SupportType.GeneralInquiry,
          title: 'Admin ticket',
          message: 'Admin cannot create a ticket directly through this endpoint.',
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 if validation fails (e.g. message too short)', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          type: SupportType.TechnicalSupport,
          title: 'Bug found',
          message: 'Short', // < 10 characters
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 for invalid support type enum', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          type: 'invalid_type',
          title: 'Valid title',
          message: 'Valid message with enough characters.',
        });

      expect(res.status).toBe(400);
    });

    it('should successfully create a support ticket for a regular user', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          type: SupportType.GeneralInquiry,
          title: 'Help with receipt export',
          message: 'Can I export all my receipts into a CSV file?',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.title).toBe('Help with receipt export');
      expect(res.body.data.user).toBe(regularUser._id.toString());
      expect(res.body.data.status).toBe(SupportStatus.Open);

      const inDb = await Support.findById(res.body.data._id);
      expect(inDb).not.toBeNull();
      expect(inDb?.title).toBe('Help with receipt export');
    });

    it('should successfully create a support ticket for a merchant', async () => {
      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          type: SupportType.BillingSupport,
          title: 'Payout delay question',
          message: 'When will the weekly payout reflect on our bank account?',
          phone: '+15551234567',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user).toBe(merchantUser._id.toString());
      expect(res.body.data.phone).toBe('+15551234567');
    });

    it('should return 429 when user creates more than 3 open tickets of same type within 24 hours', async () => {
      // Seed 3 open tickets of the same type in the last 24 hours
      for (let i = 1; i <= 3; i++) {
        await Support.create({
          user: regularUser._id,
          type: SupportType.TechnicalSupport,
          status: SupportStatus.Open,
          title: `Technical issue #${i}`,
          message: `Detailed description for technical issue #${i}`,
          createdAt: new Date(),
        });
      }

      const res = await request(app)
        .post('/api/v1/supports/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          type: SupportType.TechnicalSupport,
          title: 'Fourth ticket attempt',
          message: 'This fourth attempt should be blocked by the rate limit.',
        });

      expect(res.status).toBe(429);
      expect(res.body.message).toContain('Please wait a while and try again');
    });
  });

  describe('PATCH /api/v1/supports/:id', () => {
    let supportTicket: any;

    beforeEach(async () => {
      supportTicket = await Support.create({
        user: regularUser._id,
        type: SupportType.GeneralInquiry,
        title: 'Initial question',
        message: 'Initial question body text goes here.',
        status: SupportStatus.Open,
      });
    });

    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .patch(`/api/v1/supports/${supportTicket._id}`)
        .send({ status: SupportStatus.InProgress });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user or merchant', async () => {
      const res = await request(app)
        .patch(`/api/v1/supports/${supportTicket._id}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ status: SupportStatus.InProgress });

      expect(res.status).toBe(403);
    });

    it('should return 400 for invalid ObjectId format', async () => {
      const res = await request(app)
        .patch('/api/v1/supports/invalid-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: SupportStatus.InProgress });

      expect(res.status).toBe(400);
    });

    it('should return 400 for invalid status enum', async () => {
      const res = await request(app)
        .patch(`/api/v1/supports/${supportTicket._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'invalid_status' });

      expect(res.status).toBe(400);
    });

    it('should return 500 if ticket does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/supports/${nonExistentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: SupportStatus.InProgress });

      expect(res.status).toBe(500);
      expect(res.body.message).toContain('Failed to update support');
    });

    it('should successfully update support ticket status by Admin', async () => {
      const res = await request(app)
        .patch(`/api/v1/supports/${supportTicket._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: SupportStatus.Resolved });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(SupportStatus.Resolved);

      const inDb = await Support.findById(supportTicket._id);
      expect(inDb?.status).toBe(SupportStatus.Resolved);
    });
  });

  describe('GET /api/v1/supports/single/:id', () => {
    let supportTicket: any;

    beforeEach(async () => {
      supportTicket = await Support.create({
        user: regularUser._id,
        type: SupportType.GeneralInquiry,
        title: 'Single ticket lookup',
        message: 'Checking single ticket retrieval endpoint.',
        status: SupportStatus.Open,
      });
    });

    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get(`/api/v1/supports/single/${supportTicket._id}`);

      expect(res.status).toBe(401);
    });

    it('should return 400 for invalid ObjectId format', async () => {
      const res = await request(app)
        .get('/api/v1/supports/single/not-a-valid-id')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(400);
    });

    it('should return single ticket with populated user details', async () => {
      const res = await request(app)
        .get(`/api/v1/supports/single/${supportTicket._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data._id).toBe(supportTicket._id.toString());
      expect(res.body.data.user.email).toBe(regularUser.email);
      expect(res.body.data.user.role).toBe(UserRole.User);
    });
  });

  describe('GET /api/v1/supports/my-tickets', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/supports/my-tickets');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by Admin', async () => {
      const res = await request(app)
        .get('/api/v1/supports/my-tickets')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(403);
    });

    it('should return only tickets created by the authenticated user', async () => {
      await Support.create([
        {
          user: regularUser._id,
          type: SupportType.GeneralInquiry,
          title: 'Alice Question 1',
          message: 'Alice detailed question number one.',
          status: SupportStatus.Open,
        },
        {
          user: regularUser._id,
          type: SupportType.BillingSupport,
          title: 'Alice Question 2',
          message: 'Alice detailed question number two.',
          status: SupportStatus.Closed,
        },
        {
          user: merchantUser._id,
          type: SupportType.TechnicalSupport,
          title: 'Bob Merchant Question',
          message: 'Bob technical support ticket body.',
          status: SupportStatus.Open,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/supports/my-tickets')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.data.every((t: any) => t.user === regularUser._id.toString())).toBe(true);
    });

    it('should filter user tickets by search term', async () => {
      await Support.create([
        {
          user: regularUser._id,
          type: SupportType.GeneralInquiry,
          title: 'Refund Request for Order #100',
          message: 'Please process my refund.',
        },
        {
          user: regularUser._id,
          type: SupportType.TechnicalSupport,
          title: 'Camera crashing bug',
          message: 'The app camera crashes when opening.',
        },
      ]);

      const res = await request(app)
        .get('/api/v1/supports/my-tickets?searchTerm=Refund')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].title).toContain('Refund');
    });
  });

  describe('GET /api/v1/supports', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/supports');

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user or merchant', async () => {
      const res = await request(app)
        .get('/api/v1/supports')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return all tickets for Admin with populated user information', async () => {
      await Support.create([
        {
          user: regularUser._id,
          type: SupportType.GeneralInquiry,
          title: 'Ticket from Alice',
          message: 'Alice general inquiry message here.',
        },
        {
          user: merchantUser._id,
          type: SupportType.BillingSupport,
          title: 'Ticket from Bob',
          message: 'Bob billing inquiry message here.',
        },
      ]);

      const res = await request(app)
        .get('/api/v1/supports')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.data[0].user).toHaveProperty('email');
    });
  });
});
