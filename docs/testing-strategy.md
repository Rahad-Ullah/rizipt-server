# Testing Strategy & Architecture Guide

**Project:** `rizipt-backend`  
**Status:** Proposed / Review  
**Stack:** Node.js, Express, TypeScript, MongoDB (Mongoose), BullMQ (Redis), Elasticsearch  

---

## 1. Executive Summary & Philosophy

For `rizipt-backend`, we adopt an **Integration-First Approach** based on the **Testing Trophy** model.

```
       /  E2E (Smoke)  \       (~5%)
      /-----------------\
     /   Integration     \     (~65%)  <-- HIGHEST ROI & FOCUS
    /---------------------\
   /      Unit Tests       \   (~25%)
  /-------------------------\
 /   Static (TS / Lint)      \ (~5%)
```

### Why Integration-First for `rizipt-backend`?
1. **Decoupled Application Architecture:** `src/app.ts` configures Express routes, middlewares, and error handlers without binding to a network port or starting DB connections (those live in `src/server.ts`). This makes `supertest` integration tests fast, clean, and isolated.
2. **Brittle Nature of Pure Controller/Service Unit Tests:** Mocking complex Mongoose query chains (`Model.find().populate().sort().exec()`) or Express `req, res, next` creates high maintenance overhead without verifying if Mongoose schema validations, indexes, pre/post hooks, or real database queries actually work.
3. **High Confidence with In-Memory MongoDB:** Running integration tests against `mongodb-memory-server` executes authentic queries against an ephemeral MongoDB binary in memory. It tests the complete request lifecycle:
   $$\text{HTTP Request} \rightarrow \text{Auth / RBAC} \rightarrow \text{Zod Validation} \rightarrow \text{Controller} \rightarrow \text{Service} \rightarrow \text{Mongoose} \rightarrow \text{HTTP Response}$$

---

## 2. Testing Layers & Distribution

### Layer 1: API Integration Tests (~65% of effort)
* **What to test:**
  * Authentication & Role-Based Access Control (RBAC): Verify status `401 Unauthorized` when unauthenticated, and `403 Forbidden` when accessing restricted endpoints.
  * Zod Request Validation: Verify status `400 Bad Request` with structured error messages for invalid payloads.
  * Database operations: Happy paths (create, read, update, delete) and business conflicts (duplicate codes, out-of-stock items, invalid references).
  * Error Handling: Standardized error responses via `globalErrorHandler.ts`.

### Layer 2: Unit Tests (~25% of effort)
* **What to test:**
  * Pure helpers and utilities without external dependencies.
  * `QueryBuilder.ts`: Filter parsing, search logic, sorting, and pagination calculations.
  * JWT helper functions (`jwtHelper.ts`).
  * Complex business domain logic (e.g., wallet balances, discount calculations, date/time logic).

### Layer 3: Worker & Webhook Isolation Tests (~10% of effort)
* **What to test:**
  * BullMQ Worker Processors: Test worker processor functions in isolation by passing mock `Job` payloads directly.
  * Stripe Webhooks: Test `stripeWebhookController` using mock Stripe event payloads and mock signatures.

---

## 3. Recommended Technology Stack

| Role | Tool | Rationale |
| :--- | :--- | :--- |
| **Test Runner** | **Vitest** | Native TypeScript support out of the box via esbuild (instant startup, zero `ts-jest` compilation delay), Jest-compatible syntax (`describe`, `it`, `expect`, `vi`), and fast watch mode. |
| **HTTP Assertion** | **Supertest** | De-facto standard for Express HTTP integration testing without launching live network ports. |
| **Database** | **`mongodb-memory-server`** | In-memory ephemeral MongoDB binary. Zero external dependencies; runs on developer machines and CI pipelines seamlessly. |
| **Coverage** | **`@vitest/coverage-v8`** | Fast V8-based code coverage reporting. |

*(Alternative: Jest with `@swc/jest` can be used if team standards require Jest. However, Vitest requires significantly less boilerplate in modern TypeScript projects).*

---

## 4. Handling External Infrastructure & Side Effects

`rizipt-backend` relies on several external services. Tests must never perform real network calls to production or external resources.

```
       +---------------------------------------------+
       |             Test Suite Execution            |
       +---------------------------------------------+
              |                              |
       [Real Execution]               [Mocked Boundaries]
              |                              |
     +-----------------+          +---------------------+
     | Express App     |          | BullMQ / Redis      | -> tests/mocks/bullmq.mock.ts
     | Zod Validation  |          | Elasticsearch       | -> tests/mocks/elastic.mock.ts
     | Mongoose Models |          | AWS S3 Client       | -> tests/mocks/s3.mock.ts
     | Memory MongoDB  |          | Nodemailer          | -> tests/mocks/nodemailer.mock.ts
     +-----------------+          +---------------------+
```

1. **MongoDB:** Real queries against `mongodb-memory-server`.
2. **BullMQ / Redis:** Stubs prevent Redis socket connections and allow job queues to resolve immediately.
3. **Elasticsearch:** Client stubs prevent elastic cluster connection attempts.
4. **AWS S3:** Mock S3 client commands (`PutObjectCommand`, `DeleteObjectCommand`) to prevent accidental bucket writes.
5. **Nodemailer:** Stub transport verifies email dispatch and OTP generation without sending actual emails.

---

## 5. Target Directory & File Structure

```text
rizipt-backend/
├── .github/
│   └── workflows/
│       ├── test.yml                   # CI/CD Automated Test & Lint Workflow
│       └── release.yml
├── docs/
│   └── testing-strategy.md            # This documentation
├── tests/
│   ├── setup.ts                       # Global test hooks (MongoMemoryServer, Global Mocks)
│   ├── helpers/
│   │   ├── auth.helper.ts             # JWT token generators for test roles
│   │   └── db.helper.ts               # Database clearing & seeding utilities
│   ├── mocks/
│   │   ├── bullmq.mock.ts             # BullMQ (Queue, Worker, QueueEvents stubs)
│   │   ├── redis.mock.ts              # Redis / ioredis connection stub
│   │   ├── elastic.mock.ts            # Elasticsearch client stubs
│   │   ├── nodemailer.mock.ts         # Email delivery stub
│   │   ├── s3.mock.ts                 # AWS S3 upload/delete stub
│   │   └── stripe.mock.ts             # Stripe client stubs
│   └── integration/
│       ├── auth.test.ts               # Auth API flows (login, change-password, refresh)
│       ├── coupon.test.ts             # Coupon module API flows
│       ├── wallet.test.ts             # Wallet transaction API flows
│       └── stripe.webhook.test.ts     # Stripe webhook endpoint tests
├── src/
│   └── app/
│       └── builder/
│           └── QueryBuilder.spec.ts   # Co-located unit tests
├── vitest.config.ts                   # Vitest configuration file
└── package.json                       # Scripts for running tests
```

### 5.1 Why Dedicated Mock Files in `tests/mocks/`?
Instead of inlining all mocks directly into `tests/setup.ts`:
1. **Separation of Concerns:** Keeps `setup.ts` concise and focused strictly on the test lifecycle (starting Mongo, wiping collections, stopping Mongo).
2. **Reusability & Granular Assertions:** Dedicated mock modules can export their spy functions (e.g. `sendMailSpy`, `queueAddSpy`). Individual test suites (such as testing OTP delivery or worker dispatch) can import the mock and make assertions:
   ```typescript
   expect(sendMailSpy).toHaveBeenCalledWith(
     expect.objectContaining({ to: 'user@example.com' })
   );
   ```
3. **Maintainability:** When an SDK (e.g., `@elastic/elasticsearch` or `bullmq`) updates its API, changes are isolated to a single mock file.

---

## 6. Implementation Reference Templates

### 6.1. Vitest Configuration (`vitest.config.ts`)

```typescript
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 20000,
    hookTimeout: 20000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'dist/**',
        'node_modules/**',
        'tests/**',
        'src/server.ts',
        'src/dev-server.ts',
      ],
    },
  },
});
```

### 6.2. Mock Modules (`tests/mocks/`)

#### BullMQ Mock (`tests/mocks/bullmq.mock.ts`)
```typescript
import { vi } from 'vitest';

export const queueAddSpy = vi.fn().mockResolvedValue({ id: 'mock-job-id' });

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(() => ({
    add: queueAddSpy,
    close: vi.fn().mockResolvedValue(undefined),
  })),
  Worker: vi.fn().mockImplementation(() => ({
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  })),
  QueueEvents: vi.fn().mockImplementation(() => ({
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  })),
}));
```

#### Redis Mock (`tests/mocks/redis.mock.ts`)
```typescript
import { vi } from 'vitest';

vi.mock('ioredis', () => {
  return {
    default: vi.fn().mockImplementation(() => ({
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn().mockResolvedValue('OK'),
      del: vi.fn().mockResolvedValue(1),
      quit: vi.fn().mockResolvedValue('OK'),
      disconnect: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
    })),
  };
});
```

#### Elasticsearch Mock (`tests/mocks/elastic.mock.ts`)
```typescript
import { vi } from 'vitest';

export const elasticSearchMock = {
  index: vi.fn().mockResolvedValue({ result: 'created' }),
  search: vi.fn().mockResolvedValue({ hits: { hits: [], total: { value: 0 } } }),
  update: vi.fn().mockResolvedValue({ result: 'updated' }),
  delete: vi.fn().mockResolvedValue({ result: 'deleted' }),
  close: vi.fn().mockResolvedValue(undefined),
};

vi.mock('../src/config/elastic-search', () => ({
  elasticSearch: elasticSearchMock,
}));
```

#### Nodemailer Mock (`tests/mocks/nodemailer.mock.ts`)
```typescript
import { vi } from 'vitest';

export const sendMailSpy = vi.fn().mockResolvedValue({ messageId: 'mock-email-id' });

vi.mock('nodemailer', () => ({
  default: {
    createTransport: vi.fn().mockReturnValue({
      sendMail: sendMailSpy,
      verify: vi.fn().mockResolvedValue(true),
    }),
  },
}));
```

#### S3 Mock (`tests/mocks/s3.mock.ts`)
```typescript
import { vi } from 'vitest';

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: vi.fn().mockImplementation(() => ({
    send: vi.fn().mockResolvedValue({}),
  })),
  PutObjectCommand: vi.fn().mockImplementation(args => args),
  DeleteObjectCommand: vi.fn().mockImplementation(args => args),
}));
```

#### Stripe Mock (`tests/mocks/stripe.mock.ts`)
```typescript
import { vi } from 'vitest';

vi.mock('../src/config/stripe', () => ({
  stripe: {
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
      constructEvent: vi.fn().mockImplementation((body, signature, secret) => {
        if (signature.includes('invalid')) {
          throw new Error('Invalid signature');
        }
        return {
          id: 'mock-event-id',
          type: 'payment_intent.succeeded',
          data: { object: { id: 'mock-payment-intent', amount: 1000, currency: 'usd' } },
          receivedAt: Math.floor(Date.now() / 1000),
        };
      }),
    },
  },
}));
```

---

### 6.3. Global Test Setup (`tests/setup.ts`)

```typescript
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll } from 'vitest';

// Load all external service mocks
import './mocks/bullmq.mock';
import './mocks/redis.mock';
import './mocks/elastic.mock';
import './mocks/nodemailer.mock';
import './mocks/s3.mock';

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  // Start ephemeral MongoDB
  mongoServer = await MongoMemoryServer.create();
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
});

afterEach(async () => {
  // Wipe all collections between tests to guarantee state isolation
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
});

afterAll(async () => {
  // Gracefully terminate connections
  await mongoose.disconnect();
  await mongoServer.stop();
});
```

---

### 6.4. Authentication Test Helper (`tests/helpers/auth.helper.ts`)

```typescript
import { Secret } from 'jsonwebtoken';
import config from '../../src/config';
import { jwtHelper } from '../../src/helpers/jwtHelper';
import { UserRole } from '../../src/app/modules/user/user.constant';

export const createTestToken = (
  role: string = UserRole.User,
  userId: string = '665f1234567890abcdef1234',
  email: string = 'testuser@example.com'
): string => {
  return jwtHelper.createToken(
    { id: userId, role, email },
    config.jwt.jwt_secret as Secret,
    config.jwt.jwt_expire_in || '1h'
  );
};
```

---

### 6.5. Sample API Integration Test (`tests/integration/auth.test.ts`)

```typescript
import request from 'supertest';
import { describe, expect, it, beforeEach } from 'vitest';
import app from '../../src/app';
import { User } from '../../src/app/modules/user/user.model';
import { UserRole, UserStatus } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';

describe('Auth Module API Endpoints', () => {
  const testUserData = {
    firstName: 'John',
    lastName: 'Doe',
    email: 'john.doe@example.com',
    password: 'Password123!',
    role: UserRole.User,
    isEmailVerified: true,
    status: UserStatus.Active,
  };

  describe('POST /api/v1/auth/login', () => {
    beforeEach(async () => {
      // Seed an active, verified user for login tests
      await User.create(testUserData);
    });

    it('should return 400 when request body fails Zod validation (missing password)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'john.doe@example.com' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.errorMessages).toBeDefined();
    });

    it('should return 400 when email format is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'not-an-email',
          password: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 when user does not exist', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'unknown@example.com',
          password: 'Password123!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/doesn't exist|Invalid email/i);
    });

    it('should return 400 when password is incorrect', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUserData.email,
          password: 'WrongPassword999!',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/incorrect|Invalid email/i);
    });

    it('should return 407 if email is not verified', async () => {
      await User.updateOne(
        { email: testUserData.email },
        { isEmailVerified: false }
      );

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUserData.email,
          password: testUserData.password,
        });

      expect(res.status).toBe(407);
      expect(res.body.message).toMatch(/verify your account/i);
    });

    it('should log in successfully and return JWT tokens for valid credentials', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUserData.email,
          password: testUserData.password,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('User logged in successfully.');
      expect(res.body.data).toHaveProperty('accessToken');
      expect(res.body.data).toHaveProperty('refreshToken');
    });
  });

  describe('POST /api/v1/auth/change-password', () => {
    let createdUser: any;
    let userToken: string;

    beforeEach(async () => {
      createdUser = await User.create(testUserData);
      userToken = createTestToken(UserRole.User, createdUser._id.toString(), createdUser.email);
    });

    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .send({
          currentPassword: 'Password123!',
          newPassword: 'NewPassword456!',
          confirmPassword: 'NewPassword456!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should successfully change password when authenticated with valid payload', async () => {
      const res = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          currentPassword: 'Password123!',
          newPassword: 'NewPassword456!',
          confirmPassword: 'NewPassword456!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/Password changed successfully/i);

      // Verify new password can now be used to log in
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: testUserData.email,
          password: 'NewPassword456!',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.data).toHaveProperty('accessToken');
    });
  });
});
```

---

## 7. Implementation Roadmap & CI/CD Pipeline

### Phase 1: Infrastructure Setup (Sprint 1)
- Install packages:
  ```bash
  yarn add -D vitest supertest mongodb-memory-server @types/supertest @vitest/coverage-v8
  ```
- Create `vitest.config.ts`.
- Implement `tests/mocks/*` (BullMQ, Redis, Elasticsearch, Nodemailer, S3).
- Implement `tests/setup.ts` and `tests/helpers/auth.helper.ts`.
- Add scripts to `package.json`:
  ```json
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage"
  }
  ```

### Phase 2: Critical Path API Tests (Sprint 1 - 2)
- **Auth Module:** Register, Login, Refresh Token, Forgot/Reset Password, Change Password.
- **User & Profile Module:** Profile update, password change, role guard verification.
- **Core Business Modules:** Coupons, Redeem, Wallet, and Transactions.

### Phase 3: Utilities & Worker Verification (Sprint 2)
- Unit test `QueryBuilder` (pagination, search, filter edge cases).
- Unit test BullMQ workers with mock jobs.
- Stripe webhook handling tests with fixture payloads.

### Phase 4: CI/CD Automation (Sprint 3)
Add a test workflow file (`.github/workflows/test.yml`) to automatically run linting and tests on every pull request and push to main branches.

#### Production CI Workflow (`.github/workflows/test.yml`)
```yaml
name: 🧪 Automated Tests & Lint

on:
  push:
    branches:
      - main
      - master
      - stage
      - dev
  pull_request:
    branches:
      - main
      - master
      - stage
      - dev

jobs:
  test:
    name: Run Unit & Integration Tests
    runs-on: ubuntu-latest

    env:
      NODE_ENV: test
      PORT: 5000
      BCRYPT_SALT_ROUNDS: 10
      JWT_SECRET: test_jwt_secret_key_12345
      JWT_EXPIRE_IN: 1d
      JWT_REFRESH_SECRET: test_jwt_refresh_secret_key_12345
      JWT_REFRESH_EXPIRE_IN: 30d

    steps:
      - name: Checkout Code
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: 'yarn'

      - name: Install Dependencies
        run: yarn install --frozen-lockfile

      - name: Run ESLint Check
        run: yarn lint:check

      - name: Run Tests with Coverage
        run: yarn test:coverage

      - name: Upload Test Coverage Artifacts
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: test-coverage-report
          path: coverage/
          retention-days: 14
```

---

## 8. Best Practices & Team Guidelines

1. **Maintain State Isolation:** Never rely on state from previous tests. Always let `afterEach` clean collections so tests can run in parallel and in any order.
2. **Never Mock Mongoose Queries in Integration Tests:** Always let queries execute against the in-memory database to catch schema breaks, index constraints, and syntax errors.
3. **Always Mock Network Boundaries:** External APIs (Stripe, AWS S3, Redis, Nodemailer) must never be contacted during automated test runs. Keep their mock implementations organized in `tests/mocks/`.
4. **Test Behavior, Not Implementation:** Focus assertions on HTTP response codes, response bodies, and the resulting state in the database, rather than verifying exact internal function call counts.
