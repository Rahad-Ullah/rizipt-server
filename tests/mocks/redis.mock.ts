import { vi } from 'vitest';

export const redisMock = {
  get: vi.fn().mockResolvedValue(null),
  set: vi.fn().mockResolvedValue('OK'),
  del: vi.fn().mockResolvedValue(1),
  zrem: vi.fn().mockResolvedValue(1),
  zadd: vi.fn().mockResolvedValue(1),
  zrangebyscore: vi.fn().mockResolvedValue([]),
  pipeline: vi.fn().mockReturnValue({
    zadd: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  }),
  quit: vi.fn().mockResolvedValue('OK'),
  disconnect: vi.fn().mockResolvedValue(undefined),
  call: vi.fn().mockImplementation((command: string) => {
    if (command === 'SCRIPT') {
      return Promise.resolve('mock-script-sha');
    }
    if (command === 'EVALSHA' || command === 'EVAL') {
      return Promise.resolve([1, 60000]);
    }
    return Promise.resolve(1);
  }),
  on: vi.fn(),
};

vi.mock('ioredis', () => ({
  default: vi.fn().mockImplementation(function () {
    return redisMock;
  }),
  Redis: vi.fn().mockImplementation(function () {
    return redisMock;
  }),
}));

vi.mock('../src/config/redis', () => ({
  redis: redisMock,
}));
