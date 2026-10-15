import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Disclaimer } from '../../src/app/modules/disclaimer/disclaimer.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { DisclaimerType } from '../../src/app/modules/disclaimer/disclaimer.constants';
import { createTestToken } from '../helpers/auth.helper';
import { queueAddSpy } from '../mocks/bullmq.mock';

describe('Disclaimer Module API Integration Tests', () => {
  let regularUser: any;
  let adminUser: any;
  let superAdminUser: any;
  let userToken: string;
  let adminToken: string;
  let superAdminToken: string;

  beforeEach(async () => {
    queueAddSpy.mockClear();

    regularUser = await User.create({
      firstName: 'Normal',
      lastName: 'User',
      email: 'user.disclaimer@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Manager',
      email: 'admin.disclaimer@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin.disclaimer@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('POST /api/v1/disclaimers', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .send({
          type: DisclaimerType.TermsOfService,
          content: 'These are the terms of service.',
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          type: DisclaimerType.TermsOfService,
          content: 'These are the terms of service.',
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 for invalid disclaimer type', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: 'invalid_type',
          content: 'Some disclaimer text.',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 if content is missing', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: DisclaimerType.PrivacyPolicy,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should create Privacy Policy and enqueue broadcast notification job', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: DisclaimerType.PrivacyPolicy,
          content: '<h1>Privacy Policy</h1><p>We respect your privacy.</p>',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(DisclaimerType.PrivacyPolicy);
      expect(res.body.data.content).toContain('We respect your privacy.');

      const inDb = await Disclaimer.findOne({ type: DisclaimerType.PrivacyPolicy });
      expect(inDb).not.toBeNull();
      expect(inDb?.content).toContain('We respect your privacy.');

      // Should have enqueued a broadcast notification job
      expect(queueAddSpy).toHaveBeenCalledTimes(1);
      expect(queueAddSpy).toHaveBeenCalledWith(
        'broadcast-to-users',
        expect.objectContaining({
          payload: expect.objectContaining({
            title: 'Policy Updated',
            message: 'Privacy Policy has been updated',
          }),
        }),
        expect.any(Object),
      );
    });

    it('should create Terms of Service and enqueue broadcast notification job', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          type: DisclaimerType.TermsOfService,
          content: '<h1>Terms of Service</h1><p>Rules of using Rizipt.</p>',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(DisclaimerType.TermsOfService);

      expect(queueAddSpy).toHaveBeenCalledTimes(1);
      expect(queueAddSpy).toHaveBeenCalledWith(
        'broadcast-to-users',
        expect.objectContaining({
          payload: expect.objectContaining({
            title: 'Policy Updated',
            message: 'Terms of Service has been updated',
          }),
        }),
        expect.any(Object),
      );
    });

    it('should create About Us without enqueuing broadcast notification job', async () => {
      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: DisclaimerType.AboutUs,
          content: '<h1>About Us</h1><p>Rizipt digital receipts.</p>',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(DisclaimerType.AboutUs);

      // Should NOT enqueue broadcast notification for AboutUs
      expect(queueAddSpy).not.toHaveBeenCalled();
    });

    it('should upsert existing disclaimer content on subsequent update', async () => {
      await Disclaimer.create({
        type: DisclaimerType.UserAgreement,
        content: 'Original user agreement text.',
      });

      const res = await request(app)
        .post('/api/v1/disclaimers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          type: DisclaimerType.UserAgreement,
          content: 'Updated user agreement text v2.',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.content).toBe('Updated user agreement text v2.');

      const count = await Disclaimer.countDocuments({ type: DisclaimerType.UserAgreement });
      expect(count).toBe(1);
    });
  });

  describe('GET /api/v1/disclaimers/:type', () => {
    it('should return 400 for invalid disclaimer type parameter', async () => {
      const res = await request(app).get('/api/v1/disclaimers/not_a_valid_type');

      expect(res.status).toBe(400);
    });

    it('should return null when disclaimer has not been created yet', async () => {
      const res = await request(app).get(`/api/v1/disclaimers/${DisclaimerType.AboutUs}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeNull();
    });

    it('should publicly return existing disclaimer by type', async () => {
      await Disclaimer.create({
        type: DisclaimerType.PrivacyPolicy,
        content: '<p>Public Privacy Policy text</p>',
      });

      const res = await request(app).get(`/api/v1/disclaimers/${DisclaimerType.PrivacyPolicy}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(DisclaimerType.PrivacyPolicy);
      expect(res.body.data.content).toBe('<p>Public Privacy Policy text</p>');
    });
  });
});
