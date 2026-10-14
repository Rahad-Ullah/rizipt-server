import { vi } from 'vitest';

export const geminiGenerateContentSpy = vi.fn().mockResolvedValue({
  text: JSON.stringify({
    merchantName: 'Mock Merchant',
    items: [],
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
