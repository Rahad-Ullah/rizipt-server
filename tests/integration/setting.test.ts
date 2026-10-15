import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Setting } from '../../src/app/modules/setting/setting.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Setting Module API Integration Tests', () => {
  let regularUser: any;
  let adminUser: any;
  let superAdminUser: any;
  let userToken: string;
  let adminToken: string;
  let superAdminToken: string;

  beforeEach(async () => {
    regularUser = await User.create({
      firstName: 'Normal',
      lastName: 'User',
      email: 'user.setting@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Manager',
      email: 'admin.setting@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin.setting@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('POST /api/v1/settings', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/settings')
        .send({
          contactInfo: {
            email: 'support@rizipt.com',
          },
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user', async () => {
      const res = await request(app)
        .post('/api/v1/settings')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          contactInfo: {
            email: 'support@rizipt.com',
          },
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 if validation fails (e.g. invalid email in contactInfo)', async () => {
      const res = await request(app)
        .post('/api/v1/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          contactInfo: {
            email: 'not-an-email',
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 if validation fails (e.g. invalid URL in mobileAppLink)', async () => {
      const res = await request(app)
        .post('/api/v1/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          mobileAppLink: {
            googlePlay: 'invalid-url',
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully create settings document on initial POST', async () => {
      const payload = {
        contactInfo: {
          email: 'support@rizipt.com',
          phone: { countryCode: '+1', number: '5551234567' },
          address: '123 Tech Boulevard, Silicon Valley, CA',
        },
        mobileAppLink: {
          googlePlay: 'https://play.google.com/store/apps/details?id=com.rizipt.app',
          appleStore: 'https://apps.apple.com/app/rizipt/id123456789',
        },
        socialLink: {
          facebook: 'https://facebook.com/rizipt',
          twitter: 'https://twitter.com/rizipt',
          instagram: 'https://instagram.com/rizipt',
        },
      };

      const res = await request(app)
        .post('/api/v1/settings')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.contactInfo.email).toBe('support@rizipt.com');
      expect(res.body.data.contactInfo.phone.number).toBe('5551234567');
      expect(res.body.data.mobileAppLink.googlePlay).toBe(payload.mobileAppLink.googlePlay);
      expect(res.body.data.socialLink.facebook).toBe('https://facebook.com/rizipt');

      const count = await Setting.countDocuments();
      expect(count).toBe(1);
    });

    it('should update existing settings document without creating duplicates (upsert)', async () => {
      await Setting.create({
        contactInfo: { email: 'old@rizipt.com', address: 'Old Address' },
      });

      const res = await request(app)
        .post('/api/v1/settings')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          contactInfo: { email: 'new@rizipt.com', address: 'New HQ Address' },
          socialLink: { linkedin: 'https://linkedin.com/company/rizipt' },
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.contactInfo.email).toBe('new@rizipt.com');
      expect(res.body.data.contactInfo.address).toBe('New HQ Address');
      expect(res.body.data.socialLink.linkedin).toBe('https://linkedin.com/company/rizipt');

      const count = await Setting.countDocuments();
      expect(count).toBe(1);
    });
  });

  describe('GET /api/v1/settings', () => {
    it('should return null data when no settings have been configured', async () => {
      const res = await request(app).get('/api/v1/settings');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeNull();
    });

    it('should publicly return configured settings', async () => {
      await Setting.create({
        contactInfo: {
          email: 'public@rizipt.com',
          address: '456 Public Ave',
        },
        socialLink: {
          youtube: 'https://youtube.com/@rizipt',
        },
      });

      const res = await request(app).get('/api/v1/settings');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.contactInfo.email).toBe('public@rizipt.com');
      expect(res.body.data.socialLink.youtube).toBe('https://youtube.com/@rizipt');
    });
  });
});
