import { Secret } from 'jsonwebtoken';
import config from '../../src/config';
import { jwtHelper } from '../../src/helpers/jwtHelper';
import { UserRole } from '../../src/app/modules/user/user.constant';

export const createTestToken = (
  role: string = UserRole.User,
  userId: string = '665f1234567890abcdef1234',
  email: string = 'testuser@example.com',
): string => {
  return jwtHelper.createToken(
    { id: userId, role, email },
    (config.jwt.jwt_secret || 'test_jwt_secret_key_12345') as Secret,
    config.jwt.jwt_expire_in || '1d',
  );
};
