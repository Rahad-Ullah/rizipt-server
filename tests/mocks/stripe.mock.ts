import { vi } from 'vitest';

export const stripeMock = {
  checkout: {
    sessions: {
      create: vi.fn().mockResolvedValue({
        id: 'mock-session-id',
        url: 'https://checkout.stripe.com/pay/mock',
      }),
      retrieve: vi.fn().mockResolvedValue({ status: 'open' }),
    },
  },
  webhooks: {
    constructEvent: vi.fn().mockImplementation((body, signature) => {
      if (signature && signature.includes('invalid')) {
        throw new Error('Invalid signature');
      }
      return {
        id: 'mock-event-id',
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'mock-payment-intent',
            amount: 1000,
            currency: 'usd',
          },
        },
        receivedAt: Math.floor(Date.now() / 1000),
      };
    }),
  },
};

vi.mock('stripe', () => ({
  default: vi.fn().mockImplementation(function () {
    return stripeMock;
  }),
}));

vi.mock('../src/config/stripe', () => ({
  stripe: stripeMock,
}));
