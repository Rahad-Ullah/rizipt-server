import { vi } from 'vitest';

export const s3SendSpy = vi.fn().mockResolvedValue({});

vi.mock('@aws-sdk/client-s3', () => {
  return {
    S3Client: vi.fn().mockImplementation(function () {
      return {
        send: s3SendSpy,
      };
    }),
    PutObjectCommand: vi.fn().mockImplementation(function (args) {
      return args;
    }),
    DeleteObjectCommand: vi.fn().mockImplementation(function (args) {
      return args;
    }),
  };
});

vi.mock('../src/config/aws-s3', () => ({
  default: {
    send: s3SendSpy,
  },
}));
