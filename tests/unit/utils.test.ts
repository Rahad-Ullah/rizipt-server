import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import generateOTP from '../../src/utils/generateOTP';
import cryptoToken from '../../src/utils/cryptoToken';
import { generateSlug } from '../../src/utils/generateSlug';
import { calculateDistance } from '../../src/utils/calculateDistance';
import { timeAgo } from '../../src/utils/timeAgo';
import { toObjectId } from '../../src/utils/toObjectId';
import { jwtHelper } from '../../src/helpers/jwtHelper';

describe('Core Utilities & Helpers Unit Tests', () => {
  describe('generateOTP', () => {
    it('should generate a 4-digit numeric OTP by default', () => {
      const otp = generateOTP(4);
      expect(otp).toBeGreaterThanOrEqual(1000);
      expect(otp).toBeLessThanOrEqual(9999);
    });

    it('should generate a 6-digit numeric OTP when requested', () => {
      const otp = generateOTP(6);
      expect(otp).toBeGreaterThanOrEqual(100000);
      expect(otp).toBeLessThanOrEqual(999999);
    });
  });

  describe('cryptoToken', () => {
    it('should generate a 64-character hexadecimal random token', () => {
      const token = cryptoToken();
      expect(token).toBeTypeOf('string');
      expect(token).toHaveLength(64);
      expect(/^[0-9a-f]+$/i.test(token)).toBe(true);
    });
  });

  describe('generateSlug', () => {
    it('should convert titles into clean URL-safe slugs', () => {
      expect(generateSlug('Hello World!')).toBe('hello-world');
      expect(generateSlug('  Special &* Discount Offer -- 2026 ')).toBe('special-discount-offer-2026');
      expect(generateSlug('Multiple   Spaces___And_Dashes')).toBe('multiple-spaces-and-dashes');
    });

    it('should throw an ApiError if title is empty or invalid', () => {
      expect(() => generateSlug('')).toThrow(/Title is required/i);
      expect(() => generateSlug('   ')).toThrow(/Title is required/i);
    });
  });

  describe('calculateDistance', () => {
    it('should calculate accurate distance in km between two geo points (Haversine formula)', () => {
      // New York (40.7128, -74.0060) to London (51.5074, -0.1278) ~ 5570 km
      const distance = calculateDistance(40.7128, -74.0060, 51.5074, -0.1278);
      expect(distance).toBeGreaterThan(5500);
      expect(distance).toBeLessThan(5600);
    });

    it('should return 0 km between identical coordinates', () => {
      const distance = calculateDistance(23.8103, 90.4125, 23.8103, 90.4125);
      expect(distance).toBe(0);
    });
  });

  describe('timeAgo', () => {
    it('should return accurate human-readable relative time strings', () => {
      const now = Date.now();
      expect(timeAgo(new Date(now - 10 * 1000))).toBe('10 seconds ago');
      expect(timeAgo(new Date(now - 5 * 60 * 1000))).toBe('5 minutes ago');
      expect(timeAgo(new Date(now - 2 * 60 * 60 * 1000))).toBe('2 hours ago');
      expect(timeAgo(new Date(now - 3 * 24 * 60 * 60 * 1000))).toBe('3 days ago');
    });
  });

  describe('toObjectId', () => {
    it('should convert a valid 24-char hex string to Mongoose ObjectId', () => {
      const validHex = '665f1234567890abcdef1234';
      const objId = toObjectId(validHex);
      expect(objId).toBeInstanceOf(Types.ObjectId);
      expect(objId.toString()).toBe(validHex);
    });

    it('should throw ApiError for invalid ObjectId inputs', () => {
      expect(() => toObjectId('invalid-id')).toThrow(/Invalid object id/i);
      expect(() => toObjectId('12345')).toThrow(/Invalid object id/i);
    });
  });

  describe('jwtHelper', () => {
    const testSecret = 'secret_key_for_unit_tests_123456';
    const testPayload = { id: 'usr-123', role: 'user', email: 'test@example.com' };

    it('should sign and successfully verify a JWT token', () => {
      const token = jwtHelper.createToken(testPayload, testSecret, '1h');
      expect(token).toBeTypeOf('string');

      const verified = jwtHelper.verifyToken(token, testSecret);
      expect(verified.id).toBe(testPayload.id);
      expect(verified.role).toBe(testPayload.role);
      expect(verified.email).toBe(testPayload.email);
    });

    it('should throw an error when verifying with wrong secret', () => {
      const token = jwtHelper.createToken(testPayload, testSecret, '1h');
      expect(() => jwtHelper.verifyToken(token, 'wrong_secret')).toThrow();
    });
  });
});
