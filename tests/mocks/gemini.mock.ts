import { vi } from 'vitest';

export const geminiGenerateContentSpy = vi.fn().mockResolvedValue({
  text: JSON.stringify({
    reference: 'REC-12345',
    merchant: {
      businessName: 'Mock Merchant',
      address: '123 Test St',
      phone: '+1234567890',
    },
    lineItems: [
      { name: 'Item 1', quantity: 1, price: 50 },
      { name: 'Item 2', quantity: 2, price: 60 },
    ],
    subtotal: 100,
    taxPercentage: 10,
    taxAmount: 10,
    total: 110,
  }),
});

export const geminiMock = {
  models: {
    generateContent: geminiGenerateContentSpy,
  },
};

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return geminiMock;
  }),
}));

vi.mock('../src/config/gemini', () => ({
  gemini: geminiMock,
}));
