import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Admin } from '../../src/app/modules/admin/admin.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Admin Module API Integration Tests', () => {
  let superAdminUser: any;
  let adminUser: any;
  let regularUser: any;
  let superAdminToken: string;
  let adminToken: string;
  let userToken: string;

  beforeEach(async () => {
    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Existing',
      lastName: 'Admin',
      email: 'existing.admin@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    regularUser = await User.create({
      firstName: 'Regular',
      lastName: 'User',
      email: 'regular.user@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminToken = createTestToken(
      UserRole.SuperAdmin,
      superAdminUser._id.toString(),
      superAdminUser.email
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

  describe('POST /api/v1/admins/create', () => {
    const validAdminPayload = {
      name: 'John Admin',
      email: 'john.admin@example.com',
      password: 'Password123!',
      phone: '1234567890',
      permissions: ['MANAGE_USERS', 'MANAGE_SETTINGS'],
    };

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/admins/create')
        .send(validAdminPayload);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 403 when authenticated as regular user or admin (only super admin allowed)', async () => {
      const resUser = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send(validAdminPayload);

      expect(resUser.status).toBe(403);
      expect(resUser.body.success).toBe(false);

      const resAdmin = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validAdminPayload);

      expect(resAdmin.status).toBe(403);
      expect(resAdmin.body.success).toBe(false);
    });

    it('should return 400 when required fields are missing or password < 8 characters', async () => {
      const resMissing = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          email: 'incomplete@example.com',
        });

      expect(resMissing.status).toBe(400);
      expect(resMissing.body.success).toBe(false);

      const resShortPass = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Short Pass',
          email: 'shortpass@example.com',
          password: 'short',
        });

      expect(resShortPass.status).toBe(400);
      expect(resShortPass.body.success).toBe(false);
    });

    it('should return 409 Conflict when email already exists', async () => {
      const res = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Duplicate Admin',
          email: regularUser.email,
          password: 'Password123!',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Email already exists/i);
    });

    it('should create an admin, generate User and Admin documents, and link them properly', async () => {
      const res = await request(app)
        .post('/api/v1/admins/create')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send(validAdminPayload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Admin created successfully');
      expect(res.body.data).toHaveProperty('_id');
      expect(res.body.data.permissions).toEqual(validAdminPayload.permissions);

      // Verify User record in DB
      const dbUser = await User.findOne({ email: validAdminPayload.email });
      expect(dbUser).not.toBeNull();
      expect(dbUser?.role).toBe(UserRole.Admin);
      expect(dbUser?.status).toBe(UserStatus.Active);
      expect(dbUser?.isEmailVerified).toBe(true);
      expect(dbUser?.firstName).toBe('John');
      expect(dbUser?.lastName).toBe('Admin');
      expect(dbUser?.roleRef?.toString()).toBe(res.body.data._id.toString());

      // Verify Admin record in DB
      const dbAdmin = await Admin.findById(res.body.data._id);
      expect(dbAdmin).not.toBeNull();
      expect(dbAdmin?.user.toString()).toBe(dbUser?._id.toString());
    });
  });

  describe('PATCH /api/v1/admins/:id', () => {
    let targetAdminUser: any;
    let targetAdminProfile: any;

    beforeEach(async () => {
      targetAdminUser = await User.create({
        firstName: 'Target',
        lastName: 'Admin',
        email: 'target.admin@example.com',
        password: 'Password123!',
        role: UserRole.Admin,
        status: UserStatus.Active,
        isEmailVerified: true,
      });

      targetAdminProfile = await Admin.create({
        user: targetAdminUser._id,
        permissions: ['MANAGE_USERS'],
      });

      await User.findByIdAndUpdate(targetAdminUser._id, {
        roleRef: targetAdminProfile._id,
      });
    });

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .patch(`/api/v1/admins/${targetAdminUser._id.toString()}`)
        .send({ permissions: ['ALL_PERMISSIONS'] });

      expect(res.status).toBe(401);
    });

    it('should return 403 when called by non-super admin', async () => {
      const res = await request(app)
        .patch(`/api/v1/admins/${targetAdminUser._id.toString()}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ permissions: ['ALL_PERMISSIONS'] });

      expect(res.status).toBe(403);
    });

    it('should return 404 when user id does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/admins/${nonExistentId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ permissions: ['ALL_PERMISSIONS'] });

      expect(res.status).toBe(404);
      expect(res.body.message).toMatch(/User not found/i);
    });

    it('should successfully update admin permissions and user details', async () => {
      const res = await request(app)
        .patch(`/api/v1/admins/${targetAdminUser._id.toString()}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          name: 'Updated Admin Name',
          permissions: ['ALL_PERMISSIONS', 'EXPORT_DATA'],
          status: UserStatus.Blocked,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Admin updated successfully');
      expect(res.body.data.firstName).toBe('Updated');
      expect(res.body.data.lastName).toBe('Admin Name');
      expect(res.body.data.status).toBe(UserStatus.Blocked);

      // Verify Admin permissions updated in DB
      const updatedAdmin = await Admin.findById(targetAdminProfile._id);
      expect(updatedAdmin?.permissions).toEqual(['ALL_PERMISSIONS', 'EXPORT_DATA']);
    });
  });
});
