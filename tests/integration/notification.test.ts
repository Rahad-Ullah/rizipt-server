import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Notification } from '../../src/app/modules/notification/notification.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { NotificationQueueJob, NotificationType } from '../../src/app/modules/notification/notification.constant';
import { NotificationQueue } from '../../src/app/modules/notification/notification.queue';
import { createTestToken } from '../helpers/auth.helper';
import { queueAddSpy } from '../mocks/bullmq.mock';

describe('Notification Module API Integration Tests', () => {
  let userOne: any;
  let userTwo: any;
  let userOneToken: string;
  let userTwoToken: string;

  beforeEach(async () => {
    queueAddSpy.mockClear();

    userOne = await User.create({
      firstName: 'Alice',
      lastName: 'Notify',
      email: 'alice.notify@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userTwo = await User.create({
      firstName: 'Bob',
      lastName: 'Notify',
      email: 'bob.notify@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    userOneToken = createTestToken(UserRole.User, userOne._id.toString(), userOne.email);
    userTwoToken = createTestToken(UserRole.User, userTwo._id.toString(), userTwo.email);
  });

  describe('GET /api/v1/notifications/me', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).get('/api/v1/notifications/me');

      expect(res.status).toBe(401);
    });

    it('should return empty list and 0 unreadCount when user has no notifications', async () => {
      const res = await request(app)
        .get('/api/v1/notifications/me')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.data).toEqual([]);
      expect(res.body.data.unreadCount).toBe(0);
      expect(res.body.pagination.total).toBe(0);
    });

    it('should return notifications with timeAgo and correct unreadCount', async () => {
      // Create 2 notifications for userOne (1 unread, 1 read)
      await Notification.create([
        {
          type: NotificationType.PolicyUpdated,
          title: 'Privacy Policy Updated',
          message: 'Please review our updated Privacy Policy.',
          receiver: userOne._id,
          isRead: false,
        },
        {
          type: NotificationType.CouponCreated,
          title: 'New Coupon Available',
          message: 'Enjoy 10% off at Pizza Co.',
          receiver: userOne._id,
          isRead: true,
        },
      ]);

      // Create 1 notification for userTwo (should not appear for userOne)
      await Notification.create({
        type: NotificationType.AccountUpdated,
        title: 'Account Verified',
        message: 'Your account is active.',
        receiver: userTwo._id,
        isRead: false,
      });

      const res = await request(app)
        .get('/api/v1/notifications/me')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.data).toHaveLength(2);
      expect(res.body.data.unreadCount).toBe(1);
      expect(res.body.pagination.total).toBe(2);

      // Verify timeAgo field exists on each notification
      expect(res.body.data.data[0]).toHaveProperty('timeAgo');
      expect(res.body.data.data[1]).toHaveProperty('timeAgo');
    });

    it('should support pagination via query parameters', async () => {
      // Create 5 notifications for userOne
      for (let i = 1; i <= 5; i++) {
        await Notification.create({
          type: NotificationType.CouponCreated,
          title: `Coupon Notice #${i}`,
          message: `Notice message #${i}`,
          receiver: userOne._id,
          isRead: false,
        });
      }

      const res = await request(app)
        .get('/api/v1/notifications/me?page=1&limit=2')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.data).toHaveLength(2);
      expect(res.body.pagination.total).toBe(5);
      expect(res.body.pagination.limit).toBe(2);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.totalPage).toBe(3);
    });
  });

  describe('PATCH /api/v1/notifications/read/:id', () => {
    it('should return 401 if unauthenticated', async () => {
      const fakeId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).patch(`/api/v1/notifications/read/${fakeId}`);

      expect(res.status).toBe(401);
    });

    it('should return 400 for invalid ObjectId format', async () => {
      const res = await request(app)
        .patch('/api/v1/notifications/read/invalid-object-id')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(400);
    });

    it('should return 500 when notification does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();
      const res = await request(app)
        .patch(`/api/v1/notifications/read/${nonExistentId}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(500);
      expect(res.body.message).toContain('Notification not found');
    });

    it('should successfully mark a single notification as read', async () => {
      const notification = await Notification.create({
        type: NotificationType.PolicyUpdated,
        title: 'Terms of Service Updated',
        message: 'New terms in effect.',
        receiver: userOne._id,
        isRead: false,
      });

      const res = await request(app)
        .patch(`/api/v1/notifications/read/${notification._id}`)
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isRead).toBe(true);

      const inDb = await Notification.findById(notification._id);
      expect(inDb?.isRead).toBe(true);
    });
  });

  describe('PATCH /api/v1/notifications/read-all', () => {
    it('should return 401 if unauthenticated', async () => {
      const res = await request(app).patch('/api/v1/notifications/read-all');

      expect(res.status).toBe(401);
    });

    it('should mark all unread notifications for authenticated user as read', async () => {
      // Seed 3 unread notifications for userOne
      await Notification.create([
        {
          type: NotificationType.CouponCreated,
          title: 'Alert 1',
          receiver: userOne._id,
          isRead: false,
        },
        {
          type: NotificationType.CouponCreated,
          title: 'Alert 2',
          receiver: userOne._id,
          isRead: false,
        },
        {
          type: NotificationType.CouponCreated,
          title: 'Alert 3',
          receiver: userOne._id,
          isRead: false,
        },
      ]);

      // Seed 1 unread notification for userTwo
      const userTwoNotif = await Notification.create({
        type: NotificationType.PolicyUpdated,
        title: 'Bob Alert',
        receiver: userTwo._id,
        isRead: false,
      });

      const res = await request(app)
        .patch('/api/v1/notifications/read-all')
        .set('Authorization', `Bearer ${userOneToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify all notifications for userOne are now read
      const userOneUnreadCount = await Notification.countDocuments({
        receiver: userOne._id,
        isRead: false,
      });
      expect(userOneUnreadCount).toBe(0);

      // Verify userTwo notification remains unread
      const userTwoInDb = await Notification.findById(userTwoNotif._id);
      expect(userTwoInDb?.isRead).toBe(false);
    });
  });

  describe('NotificationQueue.broadcastToAllUsers', () => {
    it('should enqueue job to BullMQ notification queue with proper options', async () => {
      const query = { role: UserRole.User };
      const payload = {
        type: NotificationType.PolicyUpdated,
        title: 'System Maintenance',
        message: 'Scheduled downtime tonight.',
      };

      const job = await NotificationQueue.broadcastToAllUsers(query, payload);

      expect(job).toBeDefined();
      expect(queueAddSpy).toHaveBeenCalledWith(
        NotificationQueueJob.BroadcastToUsers,
        { query, payload },
        expect.objectContaining({
          attempts: 3,
          backoff: {
            type: 'exponential',
            delay: 5000,
          },
        }),
      );
    });
  });
});
