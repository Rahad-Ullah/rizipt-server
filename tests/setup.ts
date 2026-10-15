import { MongoMemoryReplSet, MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';

// Pre-set required env vars before any application module imports
process.env.NODE_ENV = 'test';
process.env.PORT = '5001';
process.env.BCRYPT_SALT_ROUNDS = process.env.BCRYPT_SALT_ROUNDS || '10';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_12345';
process.env.JWT_EXPIRE_IN = process.env.JWT_EXPIRE_IN || '1d';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test_jwt_refresh_secret_key_12345';
process.env.JWT_REFRESH_EXPIRE_IN = process.env.JWT_REFRESH_EXPIRE_IN || '30d';
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || 'sk_test_mock_secret_key';
process.env.STRIPE_API_VERSION = process.env.STRIPE_API_VERSION || '2024-06-20';
process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'test_gemini_api_key_12345';
process.env.AWS_REGION = process.env.AWS_REGION || 'us-east-1';
process.env.AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID || 'test_aws_access_key';
process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY || 'test_aws_secret_key';
process.env.S3_BUCKET_NAME = process.env.S3_BUCKET_NAME || 'test_bucket';
process.env.MEDIA_SERVER_URL = process.env.MEDIA_SERVER_URL || 'https://media.example.com';

// Global mocks
import './mocks/bullmq.mock';
import './mocks/redis.mock';
import './mocks/elastic.mock';
import './mocks/nodemailer.mock';
import './mocks/s3.mock';
import './mocks/stripe.mock';
import './mocks/gemini.mock';

let mongoInstance: MongoMemoryReplSet | MongoMemoryServer;

beforeAll(async () => {
  try {
    const replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    mongoInstance = replSet;
    const uri = replSet.getUri();
    await mongoose.connect(uri);
  } catch {
    // Fallback to standalone if replSet initialization fails
    const server = await MongoMemoryServer.create();
    mongoInstance = server;
    const uri = server.getUri();
    await mongoose.connect(uri);
  }
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoInstance) {
    await mongoInstance.stop();
  }
});
