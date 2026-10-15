import request from 'supertest';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Merchant } from '../../src/app/modules/merchant/merchant.model';
import { Customer } from '../../src/app/modules/customer/customer.model';
import { Folder } from '../../src/app/modules/folder/folder.model';
import { Receipt } from '../../src/app/modules/receipt/receipt.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { ReceiptStatus } from '../../src/app/modules/receipt/receipt.constants';
import { createTestToken } from '../helpers/auth.helper';
import { geminiGenerateContentSpy } from '../mocks/gemini.mock';
import { redisMock } from '../mocks/redis.mock';
import { sendMailSpy } from '../mocks/nodemailer.mock';
import { s3SendSpy } from '../mocks/s3.mock';

describe('Receipt Module API Integration Tests', () => {
  let regularUser: any;
  let merchantUser: any;
  let adminUser: any;
  let customerDoc: any;
  let userToken: string;
  let merchantToken: string;
  let adminToken: string;

  beforeEach(async () => {
    regularUser = await User.create({
      firstName: 'John',
      lastName: 'Doe',
      email: 'john.receipt@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    merchantUser = await User.create({
      firstName: 'Merchant',
      lastName: 'Owner',
      email: 'merchant.receipt@example.com',
      password: 'Password123!',
      role: UserRole.Merchant,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    const merchantProfile = await Merchant.create({
      user: merchantUser._id,
      businessName: 'Coffee & Books Cafe',
      businessType: 'Retail',
      address: '456 Market St, San Francisco, CA',
      phone: { countryCode: '+1', number: '5551234567' },
      isKycVerified: true,
    });

    merchantUser.roleRef = merchantProfile._id;
    await merchantUser.save();

    adminUser = await User.create({
      firstName: 'Admin',
      lastName: 'Supervisor',
      email: 'admin.receipt@example.com',
      password: 'Password123!',
      role: UserRole.Admin,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    customerDoc = await Customer.create({
      merchant: merchantProfile._id,
      name: 'Alice Customer',
      email: 'alice.customer@example.com',
    });

    userToken = createTestToken(UserRole.User, regularUser._id.toString(), regularUser.email);
    merchantToken = createTestToken(UserRole.Merchant, merchantUser._id.toString(), merchantUser.email);
    adminToken = createTestToken(UserRole.Admin, adminUser._id.toString(), adminUser.email);
  });

  describe('POST /api/v1/receipts/ocr-ai-extraction', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/ocr-ai-extraction')
        .send({ rawOcrText: 'Receipt total: $50' });

      expect(res.status).toBe(401);
    });

    it('should return 400 if rawOcrText is missing or empty', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/ocr-ai-extraction')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ rawOcrText: '   ' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully extract receipt fields using Gemini AI and release lock', async () => {
      geminiGenerateContentSpy.mockResolvedValueOnce({
        text: JSON.stringify({
          reference: 'INV-999',
          merchant: {
            businessName: 'Super Mart',
            address: '100 Main St',
            phone: '555-0101',
          },
          lineItems: [
            { name: 'Apples', quantity: 2, price: 4.5 },
            { name: 'Bread', quantity: 1, price: 2.5 },
          ],
          subtotal: 7.0,
          taxPercentage: 10,
          taxAmount: 0.7,
          total: 7.7,
        }),
      });

      const res = await request(app)
        .post('/api/v1/receipts/ocr-ai-extraction')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ rawOcrText: 'Super Mart\nApples 2 $4.50\nBread 1 $2.50\nTotal $7.70' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.reference).toBe('INV-999');
      expect(res.body.data.merchant.businessName).toBe('Super Mart');
      expect(res.body.data.lineItems).toHaveLength(2);
      expect(res.body.data.total).toBe(7.7);
      expect(geminiGenerateContentSpy).toHaveBeenCalled();
      expect(redisMock.del).toHaveBeenCalled();
    });

    it('should return 409 if another OCR extraction with same text is already in progress', async () => {
      const rawText = 'Unique Receipt OCR Content 12345';
      redisMock.set.mockResolvedValueOnce(null as any);

      const res = await request(app)
        .post('/api/v1/receipts/ocr-ai-extraction')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ rawOcrText: rawText });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Receipt is already being processed');
    });

    it('should return 400 if AI returns empty or invalid response', async () => {
      geminiGenerateContentSpy.mockResolvedValueOnce({ text: '' });

      const res = await request(app)
        .post('/api/v1/receipts/ocr-ai-extraction')
        .set('Authorization', `Bearer ${userToken}`)
        .send({ rawOcrText: 'Valid OCR text' });

      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/v1/receipts/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/create')
        .send({
          lineItems: [{ name: 'Item', quantity: 1, price: 10 }],
          subtotal: 10,
          taxPercentage: 0,
          taxAmount: 0,
          total: 10,
        });

      expect(res.status).toBe(401);
    });

    it('should return 403 if called by an Admin', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/create')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          lineItems: [{ name: 'Item', quantity: 1, price: 10 }],
          subtotal: 10,
          taxPercentage: 0,
          taxAmount: 0,
          total: 10,
        });

      expect(res.status).toBe(403);
    });

    it('should return 400 if validation fails (e.g. empty line items or negative subtotal)', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          lineItems: [],
          subtotal: -5,
          taxPercentage: 110,
          taxAmount: 0,
          total: 10,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 409 if provided customer ID does not exist', async () => {
      const fakeCustomerId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .post('/api/v1/receipts/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          customer: fakeCustomerId,
          lineItems: [{ name: 'Item 1', quantity: 1, price: 20 }],
          subtotal: 20,
          taxPercentage: 0,
          taxAmount: 0,
          total: 20,
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('Invalid customer id');
    });

    it('should create receipt and upsert folder if string folder name is provided', async () => {
      const imageUrl = 'https://cdn.example.com/receipt1.jpg';

      const res = await request(app)
        .post('/api/v1/receipts/create')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Monthly Groceries',
          image: imageUrl,
          folder: 'Groceries Folder',
          reference: 'REC-001',
          lineItems: [{ name: 'Organic Milk', quantity: 2, price: 8 }],
          subtotal: 8,
          taxPercentage: 5,
          taxAmount: 0.4,
          total: 8.4,
          status: ReceiptStatus.Draft,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.title).toBe('Monthly Groceries');
      expect(res.body.data.createdBy).toBe(regularUser._id.toString());

      // Verify folder was created
      const folder = await Folder.findOne({ name: 'Groceries Folder', createdBy: regularUser._id });
      expect(folder).not.toBeNull();
      expect(res.body.data.folder).toBe(folder!._id.toString());

      // Verify media marked as used in redis
      expect(redisMock.zrem).toHaveBeenCalled();
    });

    it('should attach merchant info and send invoice email if created by Merchant with customer and Sent status', async () => {
      const res = await request(app)
        .post('/api/v1/receipts/create')
        .set('Authorization', `Bearer ${merchantToken}`)
        .send({
          title: 'Cafe Dine-In',
          customer: customerDoc._id.toString(),
          lineItems: [{ name: 'Cappuccino', quantity: 2, price: 12 }],
          subtotal: 12,
          taxPercentage: 10,
          taxAmount: 1.2,
          total: 13.2,
          status: ReceiptStatus.Sent,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.merchant.businessName).toBe('Coffee & Books Cafe');
      expect(res.body.data.merchant.phone).toContain('5551234567');
      expect(res.body.data.status).toBe(ReceiptStatus.Sent);
      expect(sendMailSpy).toHaveBeenCalled();
    });
  });

  describe('PATCH /api/v1/receipts/:id', () => {
    let receiptDoc: any;

    beforeEach(async () => {
      receiptDoc = await Receipt.create({
        createdBy: regularUser._id,
        title: 'Initial Receipt',
        image: 'https://cdn.example.com/old-receipt.jpg',
        lineItems: [{ name: 'Item A', quantity: 1, price: 25 }],
        subtotal: 25,
        taxPercentage: 0,
        taxAmount: 0,
        total: 25,
        status: ReceiptStatus.Draft,
      });
    });

    it('should return 404 when updating non-existent receipt', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/receipts/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ title: 'New Title' });

      expect(res.status).toBe(404);
    });

    it('should return 409 if customer ID does not exist', async () => {
      const fakeCustomerId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/receipts/${receiptDoc._id}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ customer: fakeCustomerId });

      expect(res.status).toBe(409);
    });

    it('should update receipt title, total, and handle new image upload', async () => {
      const newImageUrl = 'https://cdn.example.com/new-receipt.jpg';

      const res = await request(app)
        .patch(`/api/v1/receipts/${receiptDoc._id}`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          title: 'Updated Receipt Title',
          image: newImageUrl,
          total: 35,
          folder: 'New Folder Name',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.title).toBe('Updated Receipt Title');
      expect(res.body.data.total).toBe(35);
      expect(res.body.data.image).toBe(newImageUrl);

      expect(redisMock.zrem).toHaveBeenCalled();
      expect(s3SendSpy).toHaveBeenCalled();
    });
  });

  describe('DELETE /api/v1/receipts/:id', () => {
    it('should return 404 if receipt not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .delete(`/api/v1/receipts/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(404);
    });

    it('should soft delete receipt by setting isDeleted to true', async () => {
      const receipt = await Receipt.create({
        createdBy: regularUser._id,
        lineItems: [{ name: 'To Delete', quantity: 1, price: 15 }],
        subtotal: 15,
        taxPercentage: 0,
        taxAmount: 0,
        total: 15,
      });

      const res = await request(app)
        .delete(`/api/v1/receipts/${receipt._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const inDb = await Receipt.findById(receipt._id);
      expect(inDb?.isDeleted).toBe(true);
    });
  });

  describe('GET /api/v1/receipts/single/:id', () => {
    it('should return 404 if receipt not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .get(`/api/v1/receipts/single/${fakeId}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(404);
    });

    it('should return populated receipt for authorized roles', async () => {
      const folder = await Folder.create({
        name: 'Single Receipt Folder',
        createdBy: regularUser._id,
      });

      const receipt = await Receipt.create({
        createdBy: regularUser._id,
        customer: customerDoc._id,
        folder: folder._id,
        title: 'Single Receipt Check',
        lineItems: [{ name: 'Product', quantity: 1, price: 50 }],
        subtotal: 50,
        taxPercentage: 0,
        taxAmount: 0,
        total: 50,
      });

      const res = await request(app)
        .get(`/api/v1/receipts/single/${receipt._id}`)
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data._id).toBe(receipt._id.toString());
      expect(res.body.data.customer.name).toBe(customerDoc.name);
      expect(res.body.data.folder.name).toBe('Single Receipt Folder');
    });
  });

  describe('GET /api/v1/receipts/my-receipts', () => {
    it('should return only receipts belonging to the authenticated user', async () => {
      await Receipt.create([
        {
          createdBy: regularUser._id,
          title: 'User Receipt 1',
          lineItems: [{ name: 'A', quantity: 1, price: 10 }],
          subtotal: 10,
          taxPercentage: 0,
          taxAmount: 0,
          total: 10,
        },
        {
          createdBy: regularUser._id,
          title: 'User Receipt 2',
          lineItems: [{ name: 'B', quantity: 1, price: 20 }],
          subtotal: 20,
          taxPercentage: 0,
          taxAmount: 0,
          total: 20,
        },
        {
          createdBy: merchantUser._id,
          title: 'Merchant Receipt',
          lineItems: [{ name: 'C', quantity: 1, price: 30 }],
          subtotal: 30,
          taxPercentage: 0,
          taxAmount: 0,
          total: 30,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/receipts/my-receipts')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
    });

    it('should support searching by title or reference', async () => {
      await Receipt.create([
        {
          createdBy: regularUser._id,
          title: 'Hardware Tools',
          reference: 'REF-HW-01',
          lineItems: [{ name: 'Hammer', quantity: 1, price: 15 }],
          subtotal: 15,
          taxPercentage: 0,
          taxAmount: 0,
          total: 15,
        },
        {
          createdBy: regularUser._id,
          title: 'Groceries Store',
          reference: 'REF-GC-02',
          lineItems: [{ name: 'Apples', quantity: 1, price: 5 }],
          subtotal: 5,
          taxPercentage: 0,
          taxAmount: 0,
          total: 5,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/receipts/my-receipts?searchTerm=Hardware')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].title).toBe('Hardware Tools');
    });
  });

  describe('GET /api/v1/receipts/all', () => {
    it('should return 403 when called by regular User or Merchant', async () => {
      const res = await request(app)
        .get('/api/v1/receipts/all')
        .set('Authorization', `Bearer ${userToken}`);

      expect(res.status).toBe(403);
    });

    it('should return all non-deleted receipts when called by Admin', async () => {
      await Receipt.create([
        {
          createdBy: regularUser._id,
          title: 'User Active Receipt',
          lineItems: [{ name: 'A', quantity: 1, price: 10 }],
          subtotal: 10,
          taxPercentage: 0,
          taxAmount: 0,
          total: 10,
        },
        {
          createdBy: merchantUser._id,
          title: 'Merchant Active Receipt',
          lineItems: [{ name: 'B', quantity: 1, price: 20 }],
          subtotal: 20,
          taxPercentage: 0,
          taxAmount: 0,
          total: 20,
        },
        {
          createdBy: regularUser._id,
          title: 'Deleted Receipt',
          isDeleted: true,
          lineItems: [{ name: 'C', quantity: 1, price: 30 }],
          subtotal: 30,
          taxPercentage: 0,
          taxAmount: 0,
          total: 30,
        },
      ]);

      const res = await request(app)
        .get('/api/v1/receipts/all')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
    });
  });
});
