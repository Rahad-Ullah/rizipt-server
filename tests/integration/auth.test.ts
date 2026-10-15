import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import { Secret } from 'jsonwebtoken';
import app from '../../src/app';
import config from '../../src/config';
import { jwtHelper } from '../../src/helpers/jwtHelper';
import { User } from '../../src/app/modules/user/user.model';
import { ResetToken } from '../../src/app/modules/resetToken/resetToken.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';
import { sendMailSpy } from '../mocks/nodemailer.mock';

describe('Auth Module API Integration Tests', () => {
  const sampleUser = {
    firstName: 'Charlie',
    lastName: 'Brown',
    email: 'charlie.brown@example.com',
    password: 'Password123!',
    role: UserRole.User,
    isEmailVerified: true,
    status: UserStatus.Active,
  };

  beforeEach(() => {
    sendMailSpy.mockClear();
  });

  // ==========================================
  // 1. POST /api/v1/auth/login
  // ==========================================
  describe('POST /api/v1/auth/login', () => {
    it('should return 400 when email or password is missing', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'charlie.brown@example.com' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errorMessages).toBeDefined();
    });

    it('should return 400 when email format is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'invalid-email-format',
          password: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when user does not exist in DB', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/doesn't exist|Invalid email/i);
    });

    it('should return 400 when password is incorrect', async () => {
      await User.create(sampleUser);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: 'WrongPassword999!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/incorrect|Invalid email/i);
    });

    it('should return 400 if user account is suspended or blocked', async () => {
      await User.create({
        ...sampleUser,
        status: UserStatus.Blocked,
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: sampleUser.password,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/suspended or deactivated/i);
    });

    it('should return 407 (Proxy Auth Required) and trigger OTP email when email is not verified', async () => {
      await User.create({
        ...sampleUser,
        isEmailVerified: false,
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: sampleUser.password,
        });

      expect(res.status).toBe(407);
      expect(res.body.message).toMatch(/verify your account/i);
      expect(sendMailSpy).toHaveBeenCalled();
    });

    it('should log in successfully and return accessToken and refreshToken on valid credentials', async () => {
      await User.create(sampleUser);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: sampleUser.password,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('User logged in successfully.');
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');
      expect(res.body.data.email).toBe(sampleUser.email);
      expect(res.body.data.role).toBe(UserRole.User);
    });
  });

  // ==========================================
  // 2. POST /api/v1/auth/forget-password & /generate-otp
  // ==========================================
  describe('POST /api/v1/auth/forget-password', () => {
    it('should return 400 on invalid email', async () => {
      const res = await request(app)
        .post('/api/v1/auth/forget-password')
        .send({ email: 'bad-email' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 if user does not exist', async () => {
      const res = await request(app)
        .post('/api/v1/auth/forget-password')
        .send({ email: 'unknown@example.com' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/doesn't exist|Invalid email/i);
    });

    it('should generate OTP, save to DB, send email, and return 200', async () => {
      await User.create(sampleUser);

      const res = await request(app)
        .post('/api/v1/auth/forget-password')
        .send({ email: sampleUser.email });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/one-time passcode/i);

      // Verify OTP saved in DB
      const userInDb = await User.findOne({ email: sampleUser.email }).select('+authentication');
      expect(userInDb?.authentication?.oneTimeCode).toBeDefined();
      expect(userInDb?.authentication?.expireAt).toBeDefined();
      expect(sendMailSpy).toHaveBeenCalled();
    });

    it('should generate OTP via /generate-otp endpoint and send email', async () => {
      await User.create(sampleUser);

      const res = await request(app)
        .post('/api/v1/auth/generate-otp')
        .send({ email: sampleUser.email });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(sendMailSpy).toHaveBeenCalled();
    });
  });

  // ==========================================
  // 3. POST /api/v1/auth/verify-email
  // ==========================================
  describe('POST /api/v1/auth/verify-email', () => {
    it('should return 400 when oneTimeCode is invalid / wrong', async () => {
      await User.create({
        ...sampleUser,
        authentication: {
          oneTimeCode: 1234,
          expireAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({
          email: sampleUser.email,
          oneTimeCode: 9999,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/wrong otp/i);
    });

    it('should return 400 when OTP is expired', async () => {
      await User.create({
        ...sampleUser,
        authentication: {
          oneTimeCode: 1234,
          expireAt: new Date(Date.now() - 5000), // Expired 5 seconds ago
        },
      });

      const res = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({
          email: sampleUser.email,
          oneTimeCode: 1234,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/expired/i);
    });

    it('should verify email and return tokens when user email is not yet verified', async () => {
      await User.create({
        ...sampleUser,
        isEmailVerified: false,
        authentication: {
          oneTimeCode: 5678,
          expireAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({
          email: sampleUser.email,
          oneTimeCode: 5678,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/Email verify successfully/i);
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');

      const updatedUser = await User.findOne({ email: sampleUser.email });
      expect(updatedUser?.isEmailVerified).toBe(true);
    });

    it('should return a resetToken for password reset when user is already verified', async () => {
      await User.create({
        ...sampleUser,
        isEmailVerified: true,
        authentication: {
          oneTimeCode: 4321,
          expireAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });

      const res = await request(app)
        .post('/api/v1/auth/verify-email')
        .send({
          email: sampleUser.email,
          oneTimeCode: 4321,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('resetToken');

      // Verify token created in ResetToken collection
      const tokenDoc = await ResetToken.findOne({ token: res.body.data.resetToken });
      expect(tokenDoc).not.toBeNull();
    });
  });

  // ==========================================
  // 4. POST /api/v1/auth/reset-password
  // ==========================================
  describe('POST /api/v1/auth/reset-password', () => {
    it('should return 401 when reset token is missing or invalid', async () => {
      const res = await request(app)
        .post('/api/v1/auth/reset-password')
        .set('Authorization', 'non-existent-token')
        .send({
          newPassword: 'BrandNewPassword123!',
          confirmPassword: 'BrandNewPassword123!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when newPassword and confirmPassword do not match', async () => {
      const createdUser = await User.create({
        ...sampleUser,
        authentication: { isResetPassword: true },
      });

      const resetToken = 'valid-test-crypto-token-123';
      await ResetToken.create({
        user: createdUser._id,
        token: resetToken,
        expireAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      const res = await request(app)
        .post('/api/v1/auth/reset-password')
        .set('Authorization', resetToken)
        .send({
          newPassword: 'BrandNewPassword123!',
          confirmPassword: 'MismatchPassword123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should reset password successfully and allow login with new password', async () => {
      const createdUser = await User.create({
        ...sampleUser,
        authentication: { isResetPassword: true },
      });

      const resetToken = 'valid-test-crypto-token-456';
      await ResetToken.create({
        user: createdUser._id,
        token: resetToken,
        expireAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      const res = await request(app)
        .post('/api/v1/auth/reset-password')
        .set('Authorization', resetToken)
        .send({
          newPassword: 'BrandNewPassword123!',
          confirmPassword: 'BrandNewPassword123!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/successfully reset/i);

      // Verify user can now log in with the new password
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: 'BrandNewPassword123!',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data).toHaveProperty('accessToken');
    });
  });

  // ==========================================
  // 5. POST /api/v1/auth/change-password
  // ==========================================
  describe('POST /api/v1/auth/change-password', () => {
    it('should return 401 when unauthorized / missing bearer token', async () => {
      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .send({
          currentPassword: 'Password123!',
          newPassword: 'ChangedPassword456!',
          confirmPassword: 'ChangedPassword456!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when currentPassword is wrong', async () => {
      const createdUser = await User.create(sampleUser);
      const token = createTestToken(UserRole.User, createdUser._id.toString(), createdUser.email);

      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'WrongCurrentPassword!',
          newPassword: 'ChangedPassword456!',
          confirmPassword: 'ChangedPassword456!',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Password is incorrect/i);
    });

    it('should return 400 when newPassword is the same as currentPassword', async () => {
      const createdUser = await User.create(sampleUser);
      const token = createTestToken(UserRole.User, createdUser._id.toString(), createdUser.email);

      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'Password123!',
          confirmPassword: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/different password/i);
    });

    it('should successfully change password when authenticated with valid credentials', async () => {
      const createdUser = await User.create(sampleUser);
      const token = createTestToken(UserRole.User, createdUser._id.toString(), createdUser.email);

      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${token}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'ChangedPassword456!',
          confirmPassword: 'ChangedPassword456!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/successfully changed/i);

      // Verify login works with new password
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: sampleUser.email,
          password: 'ChangedPassword456!',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data).toHaveProperty('accessToken');
    });
  });

  // ==========================================
  // 6. POST /api/v1/auth/refresh-token
  // ==========================================
  describe('POST /api/v1/auth/refresh-token', () => {
    it('should return 400 when refreshToken is missing in body', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh-token')
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return error when refreshToken signature is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: 'invalid.jwt.token' });

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/invalid token/i);
    });

    it('should generate a new accessToken with valid refreshToken', async () => {
      const createdUser = await User.create(sampleUser);
      const validRefreshToken = jwtHelper.createToken(
        { id: createdUser._id, role: createdUser.role, email: createdUser.email },
        (config.jwt.jwt_refresh_secret || 'test_jwt_refresh_secret_key_12345') as Secret,
        config.jwt.jwt_refresh_expire_in || '30d'
      );

      const res = await request(app)
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: validRefreshToken });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/Token refreshed successfully/i);
      expect(res.body.data).toHaveProperty('accessToken');
    });
  });
});
