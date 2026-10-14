import { vi } from 'vitest';

export const sendMailSpy = vi.fn().mockResolvedValue({
  accepted: ['test@example.com'],
  rejected: [],
  messageId: 'mock-message-id',
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({
      sendMail: sendMailSpy,
      verify: vi.fn().mockResolvedValue(true),
    }),
  },
}));
