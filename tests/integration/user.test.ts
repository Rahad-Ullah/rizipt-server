import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';
import { sendMailSpy } from '../mocks/nodemailer.mock';
import { redisMock } from '../mocks/redis.mock';
import { s3SendSpy } from '../mocks/s3.mock';

describe('User Module API Integration Tests', () => {
  const sampleUser = {
    firstName: 'Alice',
    lastName: 'Smith',
    email: 'alice.smith@example.com',
    password: 'Password123!',
    role: UserRole.User,
    isEmailVerified: true,
    status: UserStatus.Active,
  };

  describe('POST /api/v1/users/create-user', () => {
    it('should return 400 when required fields are missing', async () => {
      const res = await request(app)
        .post('/api/v1/users/create-user')
        .send({ email: 'incomplete@example.com' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errorMessages).toBeDefined();
    });

    it('should return 400 when password is under 8 characters', async () => {
      const res = await request(app)
        .post('/api/v1/users/create-user')
        .send({
          firstName: 'Short',
          lastName: 'Pass',
          role: UserRole.User,
          email: 'shortpass@example.com',
          password: '123',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should create user successfully, trigger email OTP, and persist in DB', async () => {
      const payload = {
        firstName: 'Bob',
        lastName: 'Taylor',
        role: UserRole.User,
        email: 'bob.taylor@example.com',
        password: 'SecurePassword123!',
      };

      const res = await request(app)
        .post('/api/v1/users/create-user')
        .send(payload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/Account created successfully/i);

      // Verify record exists in DB
      const dbUser = await User.findOne({ email: payload.email });
      expect(dbUser).not.toBeNull();
      expect(dbUser?.firstName).toBe('Bob');
      expect(dbUser?.isEmailVerified).toBe(false);
      expect(dbUser?.uid).toBeDefined(); // auto-increment uid plugin

      // Verify email verification OTP was generated and sent
      expect(sendMailSpy).toHaveBeenCalled();
    });

    it('should return 400 when attempting to register with an existing email', async () => {
      await User.create(sampleUser);

      const res = await request(app)
        .post('/api/v1/users/create-user')
        .send({
          firstName: 'Duplicate',
          lastName: 'User',
          role: UserRole.User,
          email: sampleUser.email,
          password: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/already exists/i);
    });
  });

  describe('GET /api/v1/users/profile', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/v1/users/profile');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 200 with user profile data when authenticated', async () => {
      const created = await User.create(sampleUser);
      const token = createTestToken(UserRole.User, created._id.toString(), created.email);

      const res = await request(app)
        .get('/api/v1/users/profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.email).toBe(sampleUser.email);
      expect(res.body.data.firstName).toBe(sampleUser.firstName);
    });

    it('should return 400 if user account is deleted or suspended', async () => {
      const created = await User.create({
        ...sampleUser,
        email: 'blocked@example.com',
        status: UserStatus.Blocked,
      });
      const token = createTestToken(UserRole.User, created._id.toString(), created.email);

      const res = await request(app)
        .get('/api/v1/users/profile')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/suspended or deactivated/i);
    });
  });

  describe('PATCH /api/v1/users/profile', () => {
    it('should update profile fields for authenticated user', async () => {
      const created = await User.create(sampleUser);
      const token = createTestToken(UserRole.User, created._id.toString(), created.email);

      const updateData = {
        firstName: 'Alicia',
        lastName: 'Keys',
        address: '123 Music Ave',
      };

      const res = await request(app)
        .patch('/api/v1/users/profile')
        .set('Authorization', `Bearer ${token}`)
        .send(updateData);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.firstName).toBe('Alicia');
      expect(res.body.data.lastName).toBe('Keys');
      expect(res.body.data.address).toBe('123 Music Ave');

      // Verify update persisted in DB
      const updatedUser = await User.findById(created._id);
      expect(updatedUser?.firstName).toBe('Alicia');
      expect(updatedUser?.address).toBe('123 Music Ave');
    });

    it('should update profile image, mark media as used in Redis, and delete old S3 image', async () => {
      const created = await User.create({
        ...sampleUser,
        image: 'https://media.example.com/old-avatar.jpg',
      });
      const token = createTestToken(UserRole.User, created._id.toString(), created.email);

      const newImageUrl = 'https://media.example.com/new-avatar.jpg';
      const res = await request(app)
        .patch('/api/v1/users/profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ image: newImageUrl });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.image).toBe(newImageUrl);

      expect(redisMock.zrem).toHaveBeenCalled();
      expect(s3SendSpy).toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/users/single/:id', () => {
    it('should return 400 on invalid ObjectId param', async () => {
      const token = createTestToken(UserRole.User);
      const res = await request(app)
        .get('/api/v1/users/single/invalid-id')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
    });

    it('should retrieve single user by valid ID', async () => {
      const created = await User.create(sampleUser);
      const token = createTestToken(UserRole.User);

      const res = await request(app)
        .get(`/api/v1/users/single/${created._id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data._id).toBe(created._id.toString());
      expect(res.body.data.email).toBe(sampleUser.email);
    });
  });

  describe('PATCH /api/v1/users/status/:id (RBAC Admin/SuperAdmin)', () => {
    it('should return 403 Forbidden when standard User tries to change status', async () => {
      const targetUser = await User.create(sampleUser);
      const userToken = createTestToken(UserRole.User);

      const res = await request(app)
        .patch(`/api/v1/users/status/${targetUser._id}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ status: UserStatus.Blocked });

      expect(res.status).toBe(403);
    });

    it('should allow Admin to update user status to Blocked', async () => {
      const targetUser = await User.create(sampleUser);
      const adminToken = createTestToken(UserRole.Admin);

      const res = await request(app)
        .patch(`/api/v1/users/status/${targetUser._id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: UserStatus.Blocked });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(UserStatus.Blocked);

      const updated = await User.findById(targetUser._id);
      expect(updated?.status).toBe(UserStatus.Blocked);
    });
  });

  describe('DELETE /api/v1/users/:id (RBAC Admin/SuperAdmin)', () => {
    it('should return 403 Forbidden when standard User attempts delete', async () => {
      const targetUser = await User.create(sampleUser);
      const userToken = createTestToken(UserRole.User);

      const res = await request(app)
        .delete(`/api/v1/users/${targetUser._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should soft delete user when executed by Admin', async () => {
      const targetUser = await User.create(sampleUser);
      const adminToken = createTestToken(UserRole.Admin);

      const res = await request(app)
        .delete(`/api/v1/users/${targetUser._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const deleted = await User.findById(targetUser._id);
      expect(deleted?.isDeleted).toBe(true);
    });
  });

  describe('GET /api/v1/users/all (RBAC Admin/Merchant/SuperAdmin)', () => {
    beforeEach(async () => {
      await User.create([
        {
          firstName: 'User1',
          lastName: 'Test',
          email: 'user1@example.com',
          password: 'Password123!',
          role: UserRole.User,
        },
        {
          firstName: 'User2',
          lastName: 'Test',
          email: 'user2@example.com',
          password: 'Password123!',
          role: UserRole.User,
        },
      ]);
    });

    it('should return 403 Forbidden when standard User accesses /all', async () => {
      const userToken = createTestToken(UserRole.User);
      const res = await request(app)
        .get('/api/v1/users/all')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return paginated list of users when accessed by Admin', async () => {
      const adminToken = createTestToken(UserRole.Admin);
      const res = await request(app)
        .get('/api/v1/users/all')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(2);
      expect(res.body.pagination).toBeDefined();
    });
  });
});
