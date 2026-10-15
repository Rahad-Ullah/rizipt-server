import request from 'supertest';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import app from '../../src/app';
import { createTestToken } from '../helpers/auth.helper';
import { UserRole } from '../../src/app/modules/user/user.constant';
import { MediaUploadServices } from '../../src/app/modules/mediaUpload/mediaUpload.service';
import { redisMock } from '../mocks/redis.mock';
import { s3SendSpy } from '../mocks/s3.mock';
import {
  scheduleMediaCleanupJob,
  mediaUploadQueue,
} from '../../src/app/modules/mediaUpload/mediaUpload.queue';
import { initMediaUploadWorker } from '../../src/app/modules/mediaUpload/mediaUpload.worker';

describe('MediaUpload Module API Integration & Service Tests', () => {
  let authToken: string;

  beforeEach(() => {
    vi.clearAllMocks();
    authToken = createTestToken(UserRole.User, '65f1a2b3c4d5e6f7a8b9c0d1', 'media.user@example.com');
  });

  describe('POST /api/v1/media-uploads/upload', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app).post('/api/v1/media-uploads/upload');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return empty arrays when no files are uploaded', async () => {
      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('File uploaded successfully');
      expect(res.body.data).toEqual({
        images: [],
        videos: [],
        documents: [],
      });
    });

    it('should upload single image and return cloud URL', async () => {
      const fakeImage = Buffer.from('fake image content');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('image', fakeImage, 'avatar.png');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('File uploaded successfully');
      expect(res.body.data.images).toHaveLength(1);
      expect(res.body.data.images[0]).toContain('/image/avatar-');
      expect(res.body.data.images[0]).toContain('.png');
      expect(res.body.data.videos).toEqual([]);
      expect(res.body.data.documents).toEqual([]);
      expect(s3SendSpy).toHaveBeenCalled();
    });

    it('should upload multiple file types simultaneously (image, media, doc)', async () => {
      const fakeImage = Buffer.from('fake image bytes');
      const fakeVideo = Buffer.from('fake mp4 video bytes');
      const fakeDoc = Buffer.from('fake pdf bytes');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('image', fakeImage, 'profile.jpg')
        .attach('media', fakeVideo, 'intro.mp4')
        .attach('doc', fakeDoc, 'resume.pdf');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.images).toHaveLength(1);
      expect(res.body.data.images[0]).toContain('.jpg');
      expect(res.body.data.videos).toHaveLength(1);
      expect(res.body.data.videos[0]).toContain('.mp4');
      expect(res.body.data.documents).toHaveLength(1);
      expect(res.body.data.documents[0]).toContain('.pdf');
    });

    it('should reject unsupported image MIME type with 400', async () => {
      const fakeFile = Buffer.from('fake executable');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('image', fakeFile, 'malicious.exe');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Only .jpeg, .png, .jpg, .heic, and .heics files are supported!/i);
    });

    it('should reject unsupported media MIME type with 400', async () => {
      const fakeFile = Buffer.from('fake avi bytes');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('media', fakeFile, 'video.avi');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Only .mp4 and .mp3 files are supported!/i);
    });

    it('should reject unsupported document MIME type with 400', async () => {
      const fakeFile = Buffer.from('plain text bytes');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('doc', fakeFile, 'notes.txt');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Only .pdf files are supported!/i);
    });

    it('should reject unrecognized upload field with 400', async () => {
      const fakeFile = Buffer.from('some content');

      const res = await request(app)
        .post('/api/v1/media-uploads/upload')
        .set('Authorization', `Bearer ${authToken}`)
        .attach('unexpectedField', fakeFile, 'photo.jpg');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/invalid field name/i);
    });
  });

  describe('MediaUploadServices Unit & Integration Methods', () => {
    it('uploadMedia should return empty array when given empty list', async () => {
      const result = await MediaUploadServices.uploadMedia([]);
      expect(result).toEqual([]);
    });

    it('uploadMedia should add URLs to Redis sorted set pipeline and return urls', async () => {
      const urls = ['https://media.example.com/image/1.png', 'https://media.example.com/image/2.png'];
      const result = await MediaUploadServices.uploadMedia(urls);

      expect(result).toEqual(urls);
      expect(redisMock.pipeline).toHaveBeenCalled();
    });

    it('markMediaAsUsed should remove single URL and array of URLs from Redis', async () => {
      await MediaUploadServices.markMediaAsUsed([]);
      expect(redisMock.zrem).not.toHaveBeenCalled();

      await MediaUploadServices.markMediaAsUsed('https://media.example.com/image/used.png');
      expect(redisMock.zrem).toHaveBeenCalledWith(
        'unlinked_media_uploads',
        'https://media.example.com/image/used.png'
      );

      await MediaUploadServices.markMediaAsUsed([
        'https://media.example.com/image/1.png',
        'https://media.example.com/image/2.png',
      ]);
      expect(redisMock.zrem).toHaveBeenCalledWith(
        'unlinked_media_uploads',
        'https://media.example.com/image/1.png',
        'https://media.example.com/image/2.png'
      );
    });

    it('deleteJunkMediaFiles should handle when no expired files exist', async () => {
      redisMock.zrangebyscore.mockResolvedValueOnce([]);

      await MediaUploadServices.deleteJunkMediaFiles();
      expect(redisMock.zrangebyscore).toHaveBeenCalled();
    });

    it('deleteJunkMediaFiles should delete expired files from S3 and remove from Redis', async () => {
      const expiredUrls = [
        'https://media.example.com/image/expired1.png',
        'https://media.example.com/image/expired2.png',
      ];
      redisMock.zrangebyscore.mockResolvedValueOnce(expiredUrls);

      await MediaUploadServices.deleteJunkMediaFiles();
      expect(redisMock.zrem).toHaveBeenCalledWith('unlinked_media_uploads', expiredUrls[0]);
      expect(redisMock.zrem).toHaveBeenCalledWith('unlinked_media_uploads', expiredUrls[1]);
      expect(s3SendSpy).toHaveBeenCalled();
    });
  });

  describe('Media Upload Queue & Worker', () => {
    it('scheduleMediaCleanupJob should schedule repeatable cleanup job', async () => {
      const queueAddSpy = vi.spyOn(mediaUploadQueue, 'add');
      await scheduleMediaCleanupJob();
      expect(queueAddSpy).toHaveBeenCalledWith(
        'delete-junk-media',
        {},
        expect.objectContaining({ repeat: { pattern: '0 */6 * * *' } })
      );
    });

    it('initMediaUploadWorker should instantiate BullMQ worker without crashing', () => {
      const worker = initMediaUploadWorker();
      expect(worker).toBeDefined();
    });
  });
});
