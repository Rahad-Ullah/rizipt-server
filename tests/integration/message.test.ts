import request from 'supertest';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import mongoose from 'mongoose';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { Chat } from '../../src/app/modules/chat/chat.model';
import { Message } from '../../src/app/modules/message/message.model';
import { MessageType } from '../../src/app/modules/message/message.constant';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Message Module API Integration Tests', () => {
  let sender: any;
  let receiver: any;
  let outsider: any;
  let chat: any;
  let senderToken: string;
  let receiverToken: string;
  let outsiderToken: string;

  beforeEach(async () => {
    sender = await User.create({
      firstName: 'Sender',
      lastName: 'User',
      email: 'sender.msg@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    receiver = await User.create({
      firstName: 'Receiver',
      lastName: 'User',
      email: 'receiver.msg@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    outsider = await User.create({
      firstName: 'Outsider',
      lastName: 'User',
      email: 'outsider.msg@example.com',
      password: 'Password123!',
      role: UserRole.User,
      status: UserStatus.Active,
      isEmailVerified: true,
    });

    chat = await Chat.create({
      participants: [sender._id, receiver._id],
      isDeleted: false,
    });

    senderToken = createTestToken(UserRole.User, sender._id.toString(), sender.email);
    receiverToken = createTestToken(UserRole.User, receiver._id.toString(), receiver.email);
    outsiderToken = createTestToken(UserRole.User, outsider._id.toString(), outsider.email);
  });

  describe('POST /api/v1/messages/create', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .send({
          chat: chat._id.toString(),
          type: MessageType.Text,
          text: 'Hello!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when chat ID format is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .send({
          chat: 'invalid-chat-id',
          type: MessageType.Text,
          text: 'Hello!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when sender is not a participant of the chat', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${outsiderToken}`)
        .send({
          chat: chat._id.toString(),
          type: MessageType.Text,
          text: 'I am not allowed here!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Chat not found or you are not a participant/i);
    });

    it('should return 400 when type is text but text body is empty or whitespace', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .send({
          chat: chat._id.toString(),
          type: MessageType.Text,
          text: '   ',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should successfully create a text message and persist seenBy with sender', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .send({
          chat: chat._id.toString(),
          type: MessageType.Text,
          text: 'Hey Receiver, how are you?',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Message created successfully');
      expect(res.body.data.content).toBe('Hey Receiver, how are you?');
      expect(res.body.data.type).toBe(MessageType.Text);
      expect(res.body.data.chat.toString()).toBe(chat._id.toString());
      const returnedSenderId = res.body.data.sender?._id || res.body.data.sender;
      expect(returnedSenderId.toString()).toBe(sender._id.toString());

      // DB check
      const dbMessage = await Message.findById(res.body.data._id);
      expect(dbMessage).not.toBeNull();
      expect(dbMessage?.content).toBe('Hey Receiver, how are you?');
      expect(dbMessage?.seenBy.map(id => id.toString())).toContain(sender._id.toString());
    });

    it('should emit socket events when global.io is configured', async () => {
      const emitSpy = vi.fn();
      const toSpy = vi.fn().mockReturnValue({ emit: emitSpy });
      (global as any).io = { to: toSpy, emit: emitSpy };

      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .send({
          chat: chat._id.toString(),
          type: MessageType.Text,
          text: 'Real-time test message',
        });

      expect(res.status).toBe(201);
      expect(toSpy).toHaveBeenCalledWith(`chat:${chat._id.toString()}`);
      expect(emitSpy).toHaveBeenCalledWith('getMessage', expect.any(Object));

      // Clean up global.io
      delete (global as any).io;
    });

    it('should return 400 when type is image but no image file is attached', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Image);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Image is required/i);
    });

    it('should successfully create an image message with file attachment', async () => {
      const fakeImage = Buffer.from('fake image content');

      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Image)
        .attach('image', fakeImage, 'chat-photo.jpg');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(MessageType.Image);
      expect(res.body.data.content).toContain('.jpg');
    });

    it('should return 400 when type is media but no media file is attached', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Media);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Media is required/i);
    });

    it('should successfully create a media message with video/audio file attachment', async () => {
      const fakeMedia = Buffer.from('fake mp4 video content');

      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Media)
        .attach('media', fakeMedia, 'voice-note.mp4');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(MessageType.Media);
      expect(res.body.data.content).toContain('.mp4');
    });

    it('should return 400 when type is document but no doc file is attached', async () => {
      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Document);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Document is required/i);
    });

    it('should successfully create a document message with pdf file attachment', async () => {
      const fakeDoc = Buffer.from('fake pdf content');

      const res = await request(app)
        .post('/api/v1/messages/create')
        .set('Authorization', `Bearer ${senderToken}`)
        .field('chat', chat._id.toString())
        .field('type', MessageType.Document)
        .attach('doc', fakeDoc, 'invoice.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.type).toBe(MessageType.Document);
      expect(res.body.data.content).toContain('.pdf');
    });
  });

  describe('GET /api/v1/messages/chat/:chatId', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).get(`/api/v1/messages/chat/${chat._id.toString()}`);

      expect(res.status).toBe(401);
    });

    it('should return 400 when chatId format is invalid', async () => {
      const res = await request(app)
        .get('/api/v1/messages/chat/invalid-id')
        .set('Authorization', `Bearer ${senderToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 401 when user is not a participant of the chat', async () => {
      const res = await request(app)
        .get(`/api/v1/messages/chat/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${outsiderToken}`);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Chat not found or you are not a participant/i);
    });

    it('should retrieve messages, mark unread messages as seen, and compute status flags', async () => {
      // Create message from sender
      const msg1 = await Message.create({
        chat: chat._id,
        sender: sender._id,
        type: MessageType.Text,
        content: 'First unread message',
        seenBy: [sender._id],
      });

      // Initially, receiver has not seen msg1
      expect(msg1.seenBy.map(id => id.toString())).not.toContain(receiver._id.toString());

      // Receiver fetches chat messages
      const res = await request(app)
        .get(`/api/v1/messages/chat/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${receiverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Messages retrieved successfully');
      expect(res.body.data).toHaveLength(1);
      expect(res.body.pagination).toBeDefined();

      const receivedMsg = res.body.data[0];
      expect(receivedMsg.content).toBe('First unread message');
      // For receiver: isMyMessage is false
      expect(receivedMsg.isMyMessage).toBe(false);
      // isSeen should be true because both participants have now seen it
      expect(receivedMsg.isSeen).toBe(true);

      // Verify in DB that receiver's ID was added to seenBy
      const updatedDbMsg = await Message.findById(msg1._id);
      expect(updatedDbMsg?.seenBy.map(id => id.toString())).toContain(receiver._id.toString());
    });

    it('should correctly flag isMyMessage as true for sender', async () => {
      await Message.create({
        chat: chat._id,
        sender: sender._id,
        type: MessageType.Text,
        content: 'Sender own message',
        seenBy: [sender._id],
      });

      const res = await request(app)
        .get(`/api/v1/messages/chat/${chat._id.toString()}`)
        .set('Authorization', `Bearer ${senderToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data[0].isMyMessage).toBe(true);
      // isSeen is false because receiver hasn't seen it yet
      expect(res.body.data[0].isSeen).toBe(false);
    });

    it('should support pagination query params', async () => {
      for (let i = 1; i <= 5; i++) {
        await Message.create({
          chat: chat._id,
          sender: sender._id,
          type: MessageType.Text,
          content: `Message ${i}`,
          seenBy: [sender._id],
        });
      }

      const res = await request(app)
        .get(`/api/v1/messages/chat/${chat._id.toString()}?page=1&limit=2`)
        .set('Authorization', `Bearer ${senderToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination.page).toBe(1);
      expect(res.body.pagination.limit).toBe(2);
      expect(res.body.pagination.total).toBe(5);
    });

    it('should support search query by content', async () => {
      await Message.create({
        chat: chat._id,
        sender: sender._id,
        type: MessageType.Text,
        content: 'Special keyword: alpha',
        seenBy: [sender._id],
      });

      await Message.create({
        chat: chat._id,
        sender: sender._id,
        type: MessageType.Text,
        content: 'Special keyword: beta',
        seenBy: [sender._id],
      });

      const res = await request(app)
        .get(`/api/v1/messages/chat/${chat._id.toString()}?searchTerm=alpha`)
        .set('Authorization', `Bearer ${senderToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].content).toContain('alpha');
    });
  });
});
