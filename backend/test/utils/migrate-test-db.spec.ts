import { assertPrismaTarget, buildPrismaEnv } from './migrate-test-db';

const URL_TEST = 'postgresql://grandmaok_test:x@127.0.0.1:5434/grandmaok_test';

describe('buildPrismaEnv', () => {
  it('should override DATABASE_URL without changing the original', () => {
    const env = { DATABASE_URL: 'development', PATH: '/bin' };

    expect(buildPrismaEnv(env, URL_TEST)).toEqual({
      DATABASE_URL: URL_TEST,
      PATH: '/bin',
    });
    expect(env.DATABASE_URL).toBe('development');
  });

  it('should drop dotenv settings that could override DATABASE_URL', () => {
    const env = { DOTENV_OVERRIDE: 'true', DOTENV_CONFIG_PATH: '.env' };

    expect(buildPrismaEnv(env, URL_TEST)).toEqual({ DATABASE_URL: URL_TEST });
  });
});

describe('assertPrismaTarget', () => {
  it('should accept the verified test database', () => {
    const output =
      'Datasource "db": PostgreSQL database "grandmaok_test", schema "public" at "127.0.0.1:5434"';

    expect(() => assertPrismaTarget(output, URL_TEST)).not.toThrow();
  });

  it.each([
    'Datasource "db": PostgreSQL database "grandmaok", schema "public" at "localhost:5433"',
    'Datasource "db": PostgreSQL database "grandmaok_test", schema "public" at "127.0.0.1:5433"',
    '',
  ])('should reject any other target', (output) => {
    expect(() => assertPrismaTarget(output, URL_TEST)).toThrow('連線目標');
  });
});
