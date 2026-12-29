import { isSwaggerEnabled } from './swagger.setup';

describe('isSwaggerEnabled', () => {
  it.each(['production', 'PRODUCTION', ' production '])(
    'should disable Swagger when NODE_ENV is "%s"',
    (nodeEnv) => {
      expect(isSwaggerEnabled(nodeEnv)).toBe(false);
    },
  );

  it.each([undefined, 'development', 'test'])(
    'should enable Swagger when NODE_ENV is %s',
    (nodeEnv) => {
      expect(isSwaggerEnabled(nodeEnv)).toBe(true);
    },
  );
});
