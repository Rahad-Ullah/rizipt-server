import fs from 'fs';
import path from 'path';
import readline from 'readline';

function toPascalCase(str: string): string {
  return str
    .replace(/[-_ ]+(.)/g, (_, c) => c.toUpperCase())
    .replace(/^(.)/, (_, c) => c.toUpperCase());
}

function toCamelCase(str: string): string {
  const pascal = toPascalCase(str);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

function toConstantCase(str: string): string {
  return str
    .replace(/[-\s]+/g, '_')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toUpperCase();
}

function toKebabCase(str: string): string {
  return str
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}

function pluralizeKebab(str: string): string {
  const kebab = toKebabCase(str);
  if (
    kebab.endsWith('s') ||
    kebab.endsWith('x') ||
    kebab.endsWith('ch') ||
    kebab.endsWith('sh')
  ) {
    return `${kebab}es`;
  }
  if (kebab.endsWith('y') && !/[aeiou]y$/i.test(kebab)) {
    return `${kebab.slice(0, -1)}ies`;
  }
  return `${kebab}s`;
}

type Templates = {
  interface: string;
  model: string;
  constants: string;
  validation: string;
  service: string;
  controller: string;
  route: string;
};

function createModule(name: string): void {
  const trimmed = name.trim();
  if (!trimmed) {
    console.error('❌ Error: Module name cannot be empty.');
    process.exit(1);
  }

  const pascalName = toPascalCase(trimmed); // e.g. Coupon
  const camelName = toCamelCase(trimmed); // e.g. coupon
  const constantName = toConstantCase(trimmed); // e.g. COUPON
  const folderName = camelName; // e.g. coupon
  const pluralPath = pluralizeKebab(trimmed); // e.g. coupons

  const srcPath = path.resolve(__dirname, '..');
  const folderPath = path.join(srcPath, 'app', 'modules', folderName);
  const testFolderPath = path.resolve(srcPath, '..', 'tests', 'integration');
  const testFilePath = path.join(testFolderPath, `${folderName}.test.ts`);

  // Check if module folder already exists
  if (fs.existsSync(folderPath)) {
    console.error(`❌ Module folder "${folderName}" already exists at: ${folderPath}`);
    process.exit(1);
  }

  fs.mkdirSync(folderPath, { recursive: true });
  console.log(`📁 Created module folder: src/app/modules/${folderName}`);

  const templates: Templates = {
    // 1. Interface
    interface: `import { Model } from 'mongoose';

export type I${pascalName} = {
  name: string;
  isDeleted?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type ${pascalName}Model = Model<I${pascalName}>;
`,

    // 2. Model
    model: `import { Schema, model } from 'mongoose';
import { I${pascalName}, ${pascalName}Model } from './${folderName}.interface';

const ${camelName}Schema = new Schema<I${pascalName}, ${pascalName}Model>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

export const ${pascalName} = model<I${pascalName}, ${pascalName}Model>(
  '${pascalName}',
  ${camelName}Schema
);
`,

    // 3. Constants
    constants: `export const ${constantName}_SEARCHABLE_FIELDS = ['name'];
`,

    // 4. Validation (Zod)
    validation: `import { z } from 'zod';
import { objectId } from '../../../shared/objectIdValidator';

const create${pascalName}ZodSchema = z.object({
  body: z
    .object({
      name: z.string({ required_error: 'Name is required' }).nonempty(),
    })
    .strict(),
});

const update${pascalName}ZodSchema = z.object({
  params: z
    .object({
      id: objectId('${camelName} id'),
    })
    .strict(),
  body: z
    .object({
      name: z.string().optional(),
    })
    .strict(),
});

export const ${pascalName}Validation = {
  create${pascalName}ZodSchema,
  update${pascalName}ZodSchema,
};
`,

    // 5. Service
    service: `import { StatusCodes } from 'http-status-codes';
import ApiError from '../../../errors/ApiError';
import QueryBuilder from '../../builder/QueryBuilder';
import { ${constantName}_SEARCHABLE_FIELDS } from './${folderName}.constants';
import { I${pascalName} } from './${folderName}.interface';
import { ${pascalName} } from './${folderName}.model';

const create${pascalName}ToDB = async (
  payload: I${pascalName}
): Promise<I${pascalName}> => {
  const result = await ${pascalName}.create(payload);
  return result;
};

const getAll${pascalName}sFromDB = async (query: Record<string, unknown>) => {
  const ${camelName}Query = new QueryBuilder(
    ${pascalName}.find({ isDeleted: false }),
    query
  )
    .search(${constantName}_SEARCHABLE_FIELDS)
    .filter()
    .sort()
    .paginate()
    .fields();

  const [data, pagination] = await Promise.all([
    ${camelName}Query.modelQuery.lean(),
    ${camelName}Query.getPaginationInfo(),
  ]);

  return { data, pagination };
};

const getSingle${pascalName}FromDB = async (
  id: string
): Promise<I${pascalName} | null> => {
  const result = await ${pascalName}.findById(id);
  if (!result || result.isDeleted) {
    throw new ApiError(StatusCodes.NOT_FOUND, '${pascalName} not found');
  }
  return result;
};

const update${pascalName}ToDB = async (
  id: string,
  payload: Partial<I${pascalName}>
): Promise<I${pascalName} | null> => {
  const result = await ${pascalName}.findByIdAndUpdate(id, payload, {
    new: true,
    runValidators: true,
  });
  if (!result || result.isDeleted) {
    throw new ApiError(StatusCodes.NOT_FOUND, '${pascalName} not found');
  }
  return result;
};

const delete${pascalName}FromDB = async (
  id: string
): Promise<I${pascalName} | null> => {
  const result = await ${pascalName}.findByIdAndUpdate(
    id,
    { isDeleted: true },
    { new: true }
  );
  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, '${pascalName} not found');
  }
  return result;
};

export const ${pascalName}Service = {
  create${pascalName}ToDB,
  getAll${pascalName}sFromDB,
  getSingle${pascalName}FromDB,
  update${pascalName}ToDB,
  delete${pascalName}FromDB,
};
`,

    // 6. Controller
    controller: `import { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import catchAsync from '../../../shared/catchAsync';
import sendResponse from '../../../shared/sendResponse';
import { ${pascalName}Service } from './${folderName}.service';

const create${pascalName} = catchAsync(async (req: Request, res: Response) => {
  const result = await ${pascalName}Service.create${pascalName}ToDB(req.body);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: '${pascalName} created successfully',
    data: result,
  });
});

const getAll${pascalName}s = catchAsync(async (req: Request, res: Response) => {
  const result = await ${pascalName}Service.getAll${pascalName}sFromDB(req.query);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: '${pascalName}s retrieved successfully',
    data: result.data,
    pagination: result.pagination,
  });
});

const getSingle${pascalName} = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await ${pascalName}Service.getSingle${pascalName}FromDB(id);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: '${pascalName} retrieved successfully',
    data: result,
  });
});

const update${pascalName} = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await ${pascalName}Service.update${pascalName}ToDB(id, req.body);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: '${pascalName} updated successfully',
    data: result,
  });
});

const delete${pascalName} = catchAsync(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = await ${pascalName}Service.delete${pascalName}FromDB(id);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: '${pascalName} deleted successfully',
    data: result,
  });
});

export const ${pascalName}Controller = {
  create${pascalName},
  getAll${pascalName}s,
  getSingle${pascalName},
  update${pascalName},
  delete${pascalName},
};
`,

    // 7. Route
    route: `import express from 'express';
import auth from '../../middlewares/auth';
import validateRequest from '../../middlewares/validateRequest';
import { UserRole } from '../user/user.constant';
import { ${pascalName}Controller } from './${folderName}.controller';
import { ${pascalName}Validation } from './${folderName}.validation';

const router = express.Router();

router.post(
  '/',
  auth(UserRole.Admin, UserRole.SuperAdmin),
  validateRequest(${pascalName}Validation.create${pascalName}ZodSchema),
  ${pascalName}Controller.create${pascalName}
);

router.get('/', ${pascalName}Controller.getAll${pascalName}s);

router.get('/:id', ${pascalName}Controller.getSingle${pascalName});

router.patch(
  '/:id',
  auth(UserRole.Admin, UserRole.SuperAdmin),
  validateRequest(${pascalName}Validation.update${pascalName}ZodSchema),
  ${pascalName}Controller.update${pascalName}
);

router.delete(
  '/:id',
  auth(UserRole.Admin, UserRole.SuperAdmin),
  ${pascalName}Controller.delete${pascalName}
);

export const ${camelName}Routes = router;
`,
  };

  // Write module files
  Object.entries(templates).forEach(([key, content]) => {
    const filePath = path.join(folderPath, `${folderName}.${key}.ts`);
    fs.writeFileSync(filePath, content, 'utf-8');
    console.log(`  ✓ Created: src/app/modules/${folderName}/${folderName}.${key}.ts`);
  });

  // Write Integration Test file skeleton
  if (!fs.existsSync(testFilePath)) {
    const testTemplate = `import request from 'supertest';
import { describe, expect, it } from 'vitest';
import app from '../../src/app';
import { UserRole } from '../../src/app/modules/user/user.constant';
import { createTestToken } from '../helpers/auth.helper';
import { ${pascalName} } from '../../src/app/modules/${folderName}/${folderName}.model';

describe('${pascalName} Module API Integration Tests', () => {
  const adminToken = createTestToken(UserRole.Admin);
  const userToken = createTestToken(UserRole.User);

  describe('POST /api/v1/${pluralPath}', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(app)
        .post('/api/v1/${pluralPath}')
        .send({ name: 'Test ${pascalName}' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('should return 403 when standard User attempts creation', async () => {
      const res = await request(app)
        .post('/api/v1/${pluralPath}')
        .set('Authorization', \`Bearer \${userToken}\`)
        .send({ name: 'Test ${pascalName}' });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('should return 400 on invalid body payload', async () => {
      const res = await request(app)
        .post('/api/v1/${pluralPath}')
        .set('Authorization', \`Bearer \${adminToken}\`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should create ${camelName} successfully with Admin token', async () => {
      const res = await request(app)
        .post('/api/v1/${pluralPath}')
        .set('Authorization', \`Bearer \${adminToken}\`)
        .send({ name: 'Test ${pascalName}' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Test ${pascalName}');

      const inDb = await ${pascalName}.findOne({ name: 'Test ${pascalName}' });
      expect(inDb).not.toBeNull();
    });
  });

  describe('GET /api/v1/${pluralPath}', () => {
    it('should retrieve list of ${camelName}s', async () => {
      await ${pascalName}.create({ name: '${pascalName} Sample' });

      const res = await request(app).get('/api/v1/${pluralPath}');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });
});
`;
    fs.mkdirSync(testFolderPath, { recursive: true });
    fs.writeFileSync(testFilePath, testTemplate, 'utf-8');
    console.log(`  ✓ Created test suite: tests/integration/${folderName}.test.ts`);
  }

  // Update routes/index.ts
  updateRouterFile(folderName, camelName, pluralPath);

  console.log(`\n🎉 Module "${folderName}" created and mounted successfully at "/api/v1/${pluralPath}"!`);
}

function updateRouterFile(
  folderName: string,
  camelName: string,
  pluralPath: string
): void {
  const routerPath = path.resolve(__dirname, '..', 'routes', 'index.ts');

  if (!fs.existsSync(routerPath)) {
    console.error(`❌ Router file not found at: ${routerPath}`);
    return;
  }

  let content = fs.readFileSync(routerPath, 'utf-8');
  const routeImport = `import { ${camelName}Routes } from '../app/modules/${folderName}/${folderName}.route';`;

  if (!content.includes(routeImport)) {
    if (content.includes('const router = express.Router();')) {
      content = content.replace(
        'const router = express.Router();',
        `${routeImport}\nconst router = express.Router();`
      );
    } else {
      content = `${routeImport}\n${content}`;
    }
  }

  const routeEntry = `  {\n    path: '/${pluralPath}',\n    route: ${camelName}Routes,\n  },`;

  if (!content.includes(`route: ${camelName}Routes`)) {
    const apiRoutesClosingIndex = content.lastIndexOf('];');
    if (apiRoutesClosingIndex !== -1) {
      content =
        content.slice(0, apiRoutesClosingIndex) +
        routeEntry +
        '\n' +
        content.slice(apiRoutesClosingIndex);
    }
  }

  fs.writeFileSync(routerPath, content, 'utf-8');
  console.log(`  ✓ Mounted route "/${pluralPath}" in src/routes/index.ts`);
}

// Entrypoint
const cliArg = process.argv[2];
if (cliArg) {
  createModule(cliArg);
} else {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  rl.question('📦 Enter module name (e.g. tag, brand, category): ', answer => {
    rl.close();
    createModule(answer);
  });
}
