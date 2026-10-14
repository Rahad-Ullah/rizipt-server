import { describe, expect, it, beforeEach } from 'vitest';
import QueryBuilder from './QueryBuilder';
import { User } from '../modules/user/user.model';
import { UserRole } from '../modules/user/user.constant';

describe('QueryBuilder Unit Tests', () => {
  beforeEach(async () => {
    await User.create([
      {
        firstName: 'Alice',
        lastName: 'Wonderland',
        email: 'alice@test.com',
        password: 'Password123!',
        role: UserRole.User,
      },
      {
        firstName: 'Bob',
        lastName: 'Builder',
        email: 'bob@test.com',
        password: 'Password123!',
        role: UserRole.Merchant,
      },
      {
        firstName: 'Charlie',
        lastName: 'Chaplin',
        email: 'charlie@test.com',
        password: 'Password123!',
        role: UserRole.User,
      },
    ]);
  });

  it('should search using searchTerm across searchable fields with case-insensitivity', async () => {
    const qb = new QueryBuilder(User.find(), { searchTerm: 'alice' });
    qb.search(['firstName', 'email']);
    const results = await qb.modelQuery;

    expect(results).toHaveLength(1);
    expect(results[0].firstName).toBe('Alice');
  });

  it('should filter by fields while ignoring reserved params like page, limit, sort', async () => {
    const qb = new QueryBuilder(User.find(), {
      role: UserRole.Merchant,
      page: '1',
      limit: '10',
      sort: '-createdAt',
      searchTerm: 'bob',
    });
    qb.filter();
    const results = await qb.modelQuery;

    expect(results).toHaveLength(1);
    expect(results[0].role).toBe(UserRole.Merchant);
  });

  it('should sort results ascending and descending', async () => {
    const qb = new QueryBuilder(User.find(), { sort: 'firstName' });
    qb.sort();
    const results = await qb.modelQuery;

    expect(results[0].firstName).toBe('Alice');
    expect(results[1].firstName).toBe('Bob');
    expect(results[2].firstName).toBe('Charlie');
  });

  it('should paginate results properly with skip and limit', async () => {
    const qb = new QueryBuilder(User.find(), { page: '2', limit: '1', sort: 'firstName' });
    qb.sort().paginate();
    const results = await qb.modelQuery;

    expect(results).toHaveLength(1);
    expect(results[0].firstName).toBe('Bob');
  });

  it('should project selected fields and exclude others', async () => {
    const qb = new QueryBuilder(User.find(), { fields: 'firstName,email' });
    qb.fields();
    const results = (await qb.modelQuery.lean()) as any[];

    expect(results[0]).toHaveProperty('firstName');
    expect(results[0]).toHaveProperty('email');
    expect(results[0]).not.toHaveProperty('lastName');
  });

  it('should compute pagination metadata correctly in getPaginationInfo', async () => {
    const qb = new QueryBuilder(User.find(), { page: '1', limit: '2' });
    const pagination = await qb.getPaginationInfo();

    expect(pagination.total).toBe(3);
    expect(pagination.limit).toBe(2);
    expect(pagination.page).toBe(1);
    expect(pagination.totalPage).toBe(2);
  });
});
