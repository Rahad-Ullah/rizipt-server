import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Folder } from '../../src/app/modules/folder/folder.model';
import { Receipt } from '../../src/app/modules/receipt/receipt.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Folder Module API Integration Tests', () => {
  let userOne: any;
  let userTwo: any;
  let userOneToken: string;
  let userTwoToken: string;

  beforeEach(async () => {
    userOne = await User.create({
      firstName: 'Alice',
      lastName: 'FolderOwner',
      email: 'alice.folders@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userTwo = await User.create({
      firstName: 'Bob',
      lastName: 'OtherUser',
      email: 'bob.folders@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userOneToken = createTestToken(UserRole.User, userOne._id.toString(), userOne.email);
    userTwoToken = createTestToken(UserRole.User, userTwo._id.toString(), userTwo.email);
  });

  describe('POST /api/v1/folders/create', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/folders/create')
        .send({ name: 'Receipts' });

      expect(res.status).toBe(401);
    });

    it('should return 400 if folder name is empty', async () => {
      const res = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: '' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should create root folder successfully with empty ancestors', async () => {
      const res = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: 'Tax 2026' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Tax 2026');
      expect(res.body.data.parent).toBeNull();
      expect(res.body.data.ancestors).toEqual([]);
      expect(res.body.data.createdBy).toBe(userOne._id.toString());
    });

    it('should return 409 if duplicate folder name exists in the same root directory', async () => {
      await Folder.create({
        name: 'Invoices',
        parent: null,
        ancestors: [],
        createdBy: userOne._id,
      });

      const res = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: 'Invoices' });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('already exists');
    });

    it('should return 404 if parent folder does not exist or belongs to another user', async () => {
      const otherUserFolder = await Folder.create({
        name: 'Private Folder',
        parent: null,
        ancestors: [],
        createdBy: userTwo._id,
      });

      const res = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: 'Subfolder',
          parent: otherUserFolder._id.toString(),
        });

      expect(res.status).toBe(404);
      expect(res.body.message).toContain('Parent folder not found');
    });

    it('should create child and grandchild subfolders with correct ancestor paths', async () => {
      const rootFolder = await Folder.create({
        name: 'Finance',
        parent: null,
        ancestors: [],
        createdBy: userOne._id,
      });

      // Create child
      const childRes = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: '2026 Q1',
          parent: rootFolder._id.toString(),
        });

      expect(childRes.status).toBe(201);
      expect(childRes.body.data.ancestors).toEqual([rootFolder._id.toString()]);
      const childId = childRes.body.data._id;

      // Create grandchild
      const grandchildRes = await request(app)
        .post('/api/v1/folders/create')
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: 'Travel Expenses',
          parent: childId,
        });

      expect(grandchildRes.status).toBe(201);
      expect(grandchildRes.body.data.ancestors).toEqual([
        rootFolder._id.toString(),
        childId,
      ]);
    });
  });

  describe('PATCH /api/v1/folders/:id', () => {
    let parentFolder: any;
    let childFolder: any;
    let grandChildFolder: any;

    beforeEach(async () => {
      parentFolder = await Folder.create({
        name: 'Root Level',
        parent: null,
        ancestors: [],
        createdBy: userOne._id,
      });

      childFolder = await Folder.create({
        name: 'Sub Level',
        parent: parentFolder._id,
        ancestors: [parentFolder._id],
        createdBy: userOne._id,
      });

      grandChildFolder = await Folder.create({
        name: 'Deep Level',
        parent: childFolder._id,
        ancestors: [parentFolder._id, childFolder._id],
        createdBy: userOne._id,
      });
    });

    it('should return 404 if folder to update does not exist or belongs to another user', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/folders/${fakeId}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: 'Renamed' });

      expect(res.status).toBe(404);

      const otherUserRes = await request(app)
        .patch(`/api/v1/folders/${parentFolder._id}`)
        .set('Authorization', `Bearer ${userTwoToken}`)
        .send({ name: 'Hacked' });

      expect(otherUserRes.status).toBe(404);
    });

    it('should return 400 when attempting to set folder as its own parent', async () => {
      const res = await request(app)
        .patch(`/api/v1/folders/${parentFolder._id}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: 'Root Level',
          parent: parentFolder._id.toString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Cannot set a folder as its own parent');
    });

    it('should return 400 when attempting to move a folder inside one of its own descendants', async () => {
      const res = await request(app)
        .patch(`/api/v1/folders/${parentFolder._id}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: 'Root Level',
          parent: grandChildFolder._id.toString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain('Cannot move a folder inside one of its own subfolders');
    });

    it('should return 409 if updated name collides with another folder in target parent', async () => {
      await Folder.create({
        name: 'Sibling Level',
        parent: parentFolder._id,
        ancestors: [parentFolder._id],
        createdBy: userOne._id,
      });

      const res = await request(app)
        .patch(`/api/v1/folders/${childFolder._id}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: 'Sibling Level' });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('already exists');
    });

    it('should rename folder successfully', async () => {
      const res = await request(app)
        .patch(`/api/v1/folders/${childFolder._id}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({ name: 'Renamed Sub Level' });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Renamed Sub Level');
    });

    it('should move folder and correctly update all descendants ancestors chain', async () => {
      const newParent = await Folder.create({
        name: 'Alternative Root',
        parent: null,
        ancestors: [],
        createdBy: userOne._id,
      });

      const res = await request(app)
        .patch(`/api/v1/folders/${childFolder._id}`)
        .set('Authorization', `Bearer ${userOneToken}`)
        .send({
          name: childFolder.name,
          parent: newParent._id.toString(),
        });

      expect(res.status).toBe(200);
      expect(res.body.data.parent).toBe(newParent._id.toString());
      expect(res.body.data.ancestors).toEqual([newParent._id.toString()]);

      // Verify grandChildFolder ancestors were bulk-updated
      const updatedGrandChild = await Folder.findById(grandChildFolder._id);
      expect(updatedGrandChild?.ancestors.map(id => id.toString())).toEqual([
        newParent._id.toString(),
        childFolder._id.toString(),
      ]);
    });
  });

  describe('DELETE /api/v1/folders/:id', () => {
    it('should return 404 if folder not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .delete(`/api/v1/folders/${fakeId}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(404);
    });

    it('should cascade soft-delete folder, all descendants, and associated receipts', async () => {
      const parent = await Folder.create({
        name: 'Parent To Delete',
        createdBy: userOne._id,
        ancestors: [],
      });

      const child = await Folder.create({
        name: 'Child To Delete',
        parent: parent._id,
        ancestors: [parent._id],
        createdBy: userOne._id,
      });

      const receiptInParent = await Receipt.create({
        createdBy: userOne._id,
        folder: parent._id,
        lineItems: [{ name: 'A', quantity: 1, price: 10 }],
        subtotal: 10,
        taxPercentage: 0,
        taxAmount: 0,
        total: 10,
      });

      const receiptInChild = await Receipt.create({
        createdBy: userOne._id,
        folder: child._id,
        lineItems: [{ name: 'B', quantity: 1, price: 20 }],
        subtotal: 20,
        taxPercentage: 0,
        taxAmount: 0,
        total: 20,
      });

      const res = await request(app)
        .delete(`/api/v1/folders/${parent._id}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.deletedCount).toBe(2);

      // Verify folders soft deleted
      const checkParent = await Folder.findById(parent._id);
      const checkChild = await Folder.findById(child._id);
      expect(checkParent?.isDeleted).toBe(true);
      expect(checkChild?.isDeleted).toBe(true);

      // Verify receipts soft deleted
      const checkReceipt1 = await Receipt.findById(receiptInParent._id);
      const checkReceipt2 = await Receipt.findById(receiptInChild._id);
      expect(checkReceipt1?.isDeleted).toBe(true);
      expect(checkReceipt2?.isDeleted).toBe(true);
    });
  });

  describe('GET /api/v1/folders/:id', () => {
    it('should return 404 if folder not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .get(`/api/v1/folders/${fakeId}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(404);
    });

    it('should return folder details, breadcrumbs hierarchy, and immediate subfolders', async () => {
      const root = await Folder.create({
        name: 'Root Level',
        createdBy: userOne._id,
        ancestors: [],
      });

      const intermediate = await Folder.create({
        name: 'Intermediate Level',
        parent: root._id,
        ancestors: [root._id],
        createdBy: userOne._id,
      });

      const leaf = await Folder.create({
        name: 'Target Folder',
        parent: intermediate._id,
        ancestors: [root._id, intermediate._id],
        createdBy: userOne._id,
      });

      const childInLeaf = await Folder.create({
        name: 'Sub In Target',
        parent: leaf._id,
        ancestors: [root._id, intermediate._id, leaf._id],
        createdBy: userOne._id,
      });

      const res = await request(app)
        .get(`/api/v1/folders/${leaf._id}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.currentFolder.name).toBe('Target Folder');
      expect(res.body.data.breadcrumbs).toHaveLength(2);
      expect(res.body.data.breadcrumbs[0].name).toBe('Root Level');
      expect(res.body.data.breadcrumbs[1].name).toBe('Intermediate Level');
      expect(res.body.data.folders).toHaveLength(1);
      expect(res.body.data.folders[0].name).toBe('Sub In Target');
    });
  });

  describe('GET /api/v1/folders/my-folders', () => {
    it('should return only active folders belonging to current user', async () => {
      await Folder.create([
        { name: 'Folder 1', createdBy: userOne._id, ancestors: [] },
        { name: 'Folder 2', createdBy: userOne._id, ancestors: [] },
        { name: 'Deleted Folder', createdBy: userOne._id, ancestors: [], isDeleted: true },
        { name: 'Other User Folder', createdBy: userTwo._id, ancestors: [] },
      ]);

      const res = await request(app)
        .get('/api/v1/folders/my-folders')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(2);
    });
  });
});
