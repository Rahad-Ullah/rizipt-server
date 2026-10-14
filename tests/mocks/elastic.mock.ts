import { vi } from 'vitest';

export const elasticSearchMock = {
  index: vi.fn().mockResolvedValue({ result: 'created' }),
  search: vi.fn().mockResolvedValue({ hits: { hits: [], total: { value: 0 } } }),
  update: vi.fn().mockResolvedValue({ result: 'updated' }),
  delete: vi.fn().mockResolvedValue({ result: 'deleted' }),
  indices: {
    exists: vi.fn().mockResolvedValue(true),
    create: vi.fn().mockResolvedValue({ acknowledged: true }),
    putMapping: vi.fn().mockResolvedValue({ acknowledged: true }),
  },
  close: vi.fn().mockResolvedValue(undefined),
};

vi.mock('@elastic/elasticsearch', () => ({
  Client: vi.fn().mockImplementation(function () {
    return elasticSearchMock;
  }),
}));

vi.mock('../src/config/elastic-search', () => ({
  elasticSearch: elasticSearchMock,
}));
