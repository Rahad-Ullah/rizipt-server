import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Faq } from '../../src/app/modules/faq/faq.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('FAQ Module API Integration Tests', () => {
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
      email: 'user.faq@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Manager',
      email: 'admin.faq@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    superAdminUser = await User.create({
      firstName: 'Super',
      lastName: 'Admin',
      email: 'superadmin.faq@example.com',
      password: 'Password123!',
      role: UserRole.SuperAdmin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
    superAdminToken = createTestToken(UserRole.SuperAdmin, superAdminUser._id.toString(), superAdminUser.email);
  });

  describe('POST /api/v1/faqs/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/faqs/create')
        .send({
          question: 'How do I scan receipts?',
          answer: 'Use the mobile app camera to scan your receipt.',
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by a regular user', async () => {
      const res = await request(app)
        .post('/api/v1/faqs/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          question: 'How do I scan receipts?',
          answer: 'Use the mobile app camera to scan your receipt.',
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 if validation fails (e.g. missing answer)', async () => {
      const res = await request(app)
        .post('/api/v1/faqs/create')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          question: 'Incomplete FAQ?',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully create an FAQ when called by Admin', async () => {
      const res = await request(app)
        .post('/api/v1/faqs/create')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          question: 'How do I redeem coupons?',
          answer: 'Show the barcode at the merchant checkout counter.',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.question).toBe('How do I redeem coupons?');
      expect(res.body.data.answer).toBe('Show the barcode at the merchant checkout counter.');

      const inDb = await Faq.findById(res.body.data._id);
      expect(inDb).not.toBeNull();
      expect(inDb?.question).toBe('How do I redeem coupons?');
    });

    it('should return 409 if an FAQ with the same question already exists', async () => {
      await Faq.create({
        question: 'Duplicate question test?',
        answer: 'First answer',
      });

      const res = await request(app)
        .post('/api/v1/faqs/create')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          question: 'Duplicate question test?',
          answer: 'Second answer',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Question already exists');
    });
  });

  describe('PATCH /api/v1/faqs/:id', () => {
    it('should return 401 if unauthenticated', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/faqs/${fakeId}`)
        .send({ answer: 'Updated' });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/faqs/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ answer: 'Updated' });

      expect(res.status).toBe(403);
    });

    it('should return 400 for invalid ObjectId format', async () => {
      const res = await request(app)
        .patch('/api/v1/faqs/invalid-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ answer: 'Updated answer' });

      expect(res.status).toBe(400);
    });

    it('should return 404 if FAQ does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/faqs/${nonExistentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ answer: 'Updated answer' });

      expect(res.status).toBe(404);
      expect(res.body.message).toContain('FAQ not found');
    });

    it('should successfully update FAQ when called by Admin or SuperAdmin', async () => {
      const faq = await Faq.create({
        question: 'What payment methods are supported?',
        answer: 'Credit cards only.',
      });

      const res = await request(app)
        .patch(`/api/v1/faqs/${faq._id}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          answer: 'Credit cards, Apple Pay, and Google Pay are supported.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.answer).toBe('Credit cards, Apple Pay, and Google Pay are supported.');

      const inDb = await Faq.findById(faq._id);
      expect(inDb?.answer).toBe('Credit cards, Apple Pay, and Google Pay are supported.');
    });
  });

  describe('DELETE /api/v1/faqs/:id', () => {
    it('should return 401 if unauthenticated', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).delete(`/api/v1/faqs/${fakeId}`);

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by regular user', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .delete(`/api/v1/faqs/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return 400 for invalid ObjectId parameter', async () => {
      const res = await request(app)
        .delete('/api/v1/faqs/123-bad-id')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });

    it('should return 404 if FAQ to delete does not exist', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .delete(`/api/v1/faqs/${fakeId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain('FAQ not found');
    });

    it('should successfully delete FAQ from database', async () => {
      const faq = await Faq.create({
        question: 'Temporary FAQ?',
        answer: 'To be removed.',
      });

      const res = await request(app)
        .delete(`/api/v1/faqs/${faq._id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const inDb = await Faq.findById(faq._id);
      expect(inDb).toBeNull();
    });
  });

  describe('GET /api/v1/faqs/:id', () => {
    it('should return 400 for invalid ObjectId format', async () => {
      const res = await request(app).get('/api/v1/faqs/not-a-valid-id');

      expect(res.status).toBe(400);
    });

    it('should return 404 if FAQ does not exist', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).get(`/api/v1/faqs/${fakeId}`);

      expect(res.status).toBe(404);
      expect(res.body.message).toContain('FAQ not found');
    });

    it('should publicly return FAQ details by ID', async () => {
      const faq = await Faq.create({
        question: 'Is Rizipt free to use?',
        answer: 'Yes, Rizipt is free for individual shoppers.',
      });

      const res = await request(app).get(`/api/v1/faqs/${faq._id}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.question).toBe('Is Rizipt free to use?');
      expect(res.body.data.answer).toBe('Yes, Rizipt is free for individual shoppers.');
    });
  });

  describe('GET /api/v1/faqs', () => {
    it('should publicly return all FAQs', async () => {
      await Faq.create([
        { question: 'FAQ 1', answer: 'Ans 1' },
        { question: 'FAQ 2', answer: 'Ans 2' },
      ]);

      const res = await request(app).get('/api/v1/faqs');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
    });

    it('should return empty array if no FAQs exist', async () => {
      const res = await request(app).get('/api/v1/faqs');

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
    });
  });
});
