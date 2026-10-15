import { vi } from 'vitest';

export const queueAddSpy = vi.fn().mockResolvedValue({ id: 'mock-job-id' });

export const bullmqMock = {
  queueAddSpy,
  Queue: vi.fn().mockImplementation(function () {
    return {
      add: queueAddSpy,
      close: vi.fn().mockResolvedValue(undefined),
    };
  }),
  Worker: vi.fn().mockImplementation(function () {
    return {
      on: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
  }),
  QueueEvents: vi.fn().mockImplementation(function () {
    return {
      on: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
  }),
};

vi.mock('bullmq', () => bullmqMock);

