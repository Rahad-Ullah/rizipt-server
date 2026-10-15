import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Chat } from '../../src/app/modules/chat/chat.model';
import { Message } from '../../src/app/modules/message/message.model';
import { MessageType } from '../../src/app/modules/message/message.constant';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Chat Module API Integration Tests', () => {
  let user1: any;
  let user2: any;
  let user3: any;
  let tokenUser1: string;
  let tokenUser2: string;
  let tokenUser3: string;

  beforeEach(async () => {
    user1 = await User.create({
      firstName: 'Alice',
      lastName: 'Cooper',
      email: 'alice.cooper@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    user2 = await User.create({
      firstName: 'Bob',
      lastName: 'Marley',
      email: 'bob.marley@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    user3 = await User.create({
      firstName: 'Charlie',
      lastName: 'Puth',
      email: 'charlie.puth@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    tokenUser1 = createTestToken(UserRole.User, user1._id.toString(), user1.email);
    tokenUser2 = createTestToken(UserRole.User, user2._id.toString(), user2.email);
    tokenUser3 = createTestToken(UserRole.User, user3._id.toString(), user3.email);
  });

  describe('POST /api/v1/chats/create', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/chats/create')
        .send({ participants: [user2._id.toString()] });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when participants is empty or missing', async () => {
      const res = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser1}`)
        .send({ participants: [] });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when participant ID is invalid ObjectId', async () => {
      const res = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser1}`)
        .send({ participants: ['invalid-id-format'] });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should create a new 1-on-1 chat and include authenticated user in participants', async () => {
      const res = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser1}`)
        .send({ participants: [user2._id.toString()] });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Chat created successfully');
      expect(res.body.data).toHaveProperty('_id');

      const participantIds = res.body.data.participants.map((id: any) => id.toString());
      expect(participantIds).toContain(user1._id.toString());
      expect(participantIds).toContain(user2._id.toString());

      // Verify in DB
      const dbChat = await Chat.findById(res.body.data._id);
      expect(dbChat).not.toBeNull();
      expect(dbChat?.isDeleted).toBe(false);
    });

    it('should return existing chat without duplicate when called again with same participants', async () => {
      // First call
      const firstRes = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser1}`)
        .send({ participants: [user2._id.toString()] });

      expect(firstRes.status).toBe(200);
      const chatId = firstRes.body.data._id;

      // Second call by user2 with user1
      const secondRes = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser2}`)
        .send({ participants: [user1._id.toString()] });

      expect(secondRes.status).toBe(200);
      expect(secondRes.body.data._id.toString()).toBe(chatId.toString());

      const totalChats = await Chat.countDocuments();
      expect(totalChats).toBe(1);
    });

    it('should create group chat when multiple participants are provided', async () => {
      const res = await request(app)
        .post('/api/v1/chats/create')
        .set('Authorization', `Bearer ${tokenUser1}`)
        .send({
          participants: [user2._id.toString(), user3._id.toString()],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.participants).toHaveLength(3);
    });
  });

  describe('GET /api/v1/chats/me', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/v1/chats/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return empty list when user has no chats', async () => {
      const res = await request(app)
        .get('/api/v1/chats/me')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual([]);
    });

    it('should return user chats, excluding soft-deleted chats', async () => {
      // Active chat between user1 and user2
      const activeChat = await Chat.create({
        participants: [user1._id, user2._id],
        isDeleted: false,
      });

      // Soft-deleted chat between user1 and user3
      await Chat.create({
        participants: [user1._id, user3._id],
        isDeleted: true,
      });

      const res = await request(app)
        .get('/api/v1/chats/me')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]._id.toString()).toBe(activeChat._id.toString());
    });

    it('should correctly calculate unreadCount and lastMessage for the chat', async () => {
      const chat = await Chat.create({
        participants: [user1._id, user2._id],
        isDeleted: false,
      });

      // Message 1 from user2 (seen by user2 only)
      await Message.create({
        chat: chat._id,
        sender: user2._id,
        type: MessageType.Text,
        content: 'Hello Alice!',
        seenBy: [user2._id],
      });

      // Message 2 from user2 (seen by user2 only)
      await Message.create({
        chat: chat._id,
        sender: user2._id,
        type: MessageType.Text,
        content: 'Are you there?',
        seenBy: [user2._id],
      });

      const res = await request(app)
        .get('/api/v1/chats/me')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].unreadCount).toBe(2);
      expect(res.body.data[0].lastMessage).not.toBeNull();
      expect(res.body.data[0].lastMessage.content).toBe('Are you there?');
    });
  });

  describe('GET /api/v1/chats/single/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).get(`/api/v1/chats/single/${validId}`);

      expect(res.status).toBe(401);
    });

    it('should return 400 when chat ID format is invalid', async () => {
      const res = await request(app)
        .get('/api/v1/chats/single/not-valid-id')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when user is not a participant of the chat', async () => {
      const chat = await Chat.create({
        participants: [user1._id, user2._id],
        isDeleted: false,
      });

      // user3 tries to access user1 & user2 chat
      const res = await request(app)
        .get(`/api/v1/chats/single/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${tokenUser3}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/not a participant/i);
    });

    it('should return 200 and populated chat details when participant requests', async () => {
      const chat = await Chat.create({
        participants: [user1._id, user2._id],
        isDeleted: false,
      });

      const res = await request(app)
        .get(`/api/v1/chats/single/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Chat retrieved successfully');
      expect(res.body.data._id.toString()).toBe(chat._id.toString());
      expect(res.body.data).toHaveProperty('anotherParticipant');
      expect(res.body.data.anotherParticipant._id.toString()).toBe(user2._id.toString());
    });
  });

  describe('DELETE /api/v1/chats/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const res = await request(app).delete(`/api/v1/chats/${validId}`);

      expect(res.status).toBe(401);
    });

    it('should return 400 when chat ID format is invalid', async () => {
      const res = await request(app)
        .delete('/api/v1/chats/invalid-chat-id')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(400);
    });

    it('should return 404 when chat does not exist', async () => {
      const nonExistentId = new mongoose.Types.ObjectId().toString();

      const res = await request(app)
        .delete(`/api/v1/chats/${nonExistentId}`)
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Chat not found/i);
    });

    it('should soft-delete chat and set isDeleted to true', async () => {
      const chat = await Chat.create({
        participants: [user1._id, user2._id],
        isDeleted: false,
      });

      const res = await request(app)
        .delete(`/api/v1/chats/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const updatedChat = await Chat.findById(chat._id);
      expect(updatedChat?.isDeleted).toBe(true);

      // Verify it no longer appears in user1's /chats/me
      const meRes = await request(app)
        .get('/api/v1/chats/me')
        .set('Authorization', `Bearer ${tokenUser1}`);

      expect(meRes.body.data).toHaveLength(0);
    });
  });
});
