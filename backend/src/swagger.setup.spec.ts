import { isSwaggerEnabled } from './swagger.setup';

describe('isSwaggerEnabled', () => {
  it.each([
    ['development', 'true'],
    ['test', 'true'],
    [' Development ', ' TRUE '],
  ])(
    'should be enabled when NODE_ENV="%s" and SWAGGER_ENABLED="%s"',
    (nodeEnv, swaggerEnabled) => {
      expect(isSwaggerEnabled(nodeEnv, swaggerEnabled)).toBe(true);
    },
  );

  it.each(['true', 'TRUE', 'false', '', undefined])(
    'should be disabled in production when SWAGGER_ENABLED is %p',
    (swaggerEnabled) => {
      expect(isSwaggerEnabled('production', swaggerEnabled)).toBe(false);
      expect(isSwaggerEnabled(' PRODUCTION ', swaggerEnabled)).toBe(false);
    },
  );

  it.each([undefined, '', '   ', 'developement', 'dev', 'prod', 'staging'])(
    'should be disabled when NODE_ENV is %p, even if SWAGGER_ENABLED is true',
    (nodeEnv) => {
      expect(isSwaggerEnabled(nodeEnv, 'true')).toBe(false);
    },
  );

  it.each([undefined, '', '   ', 'false', '1', 'yes', 'on', 'ture', '"true"'])(
    'should be disabled when SWAGGER_ENABLED is %p',
    (swaggerEnabled) => {
      expect(isSwaggerEnabled('development', swaggerEnabled)).toBe(false);
      expect(isSwaggerEnabled('test', swaggerEnabled)).toBe(false);
    },
  );

  it('should be disabled when both variables are missing', () => {
    expect(isSwaggerEnabled(undefined, undefined)).toBe(false);
  });
});
