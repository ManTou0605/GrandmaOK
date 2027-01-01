import { describeStartupError } from './startup-error';

const PASSWORD = 'unit-test-secret';
const URL_WITH_PASSWORD = `postgresql://user:${PASSWORD}@db.example:5432/app`;

describe('describeStartupError', () => {
  it('should output the class name, code and call location', () => {
    const error = Object.assign(new TypeError('boom'), { code: 'EADDRINUSE' });
    const [summary, ...frames] = describeStartupError(error).split('\n');

    expect(summary).toBe('TypeError / EADDRINUSE');
    expect(frames[0]).toContain('startup-error.spec.ts');
  });

  it('should output the cause reported by the Prisma driver adapter', () => {
    const error = Object.assign(new Error('boom'), {
      code: 'P2010',
      meta: { driverAdapterError: { cause: { kind: 'AuthenticationFailed' } } },
    });

    expect(describeStartupError(error)).toMatch(
      /^Error \/ P2010 \/ AuthenticationFailed\n/,
    );
  });

  it('should not output the message or any other property', () => {
    const error = Object.assign(
      new Error(`Invalid URL\n${URL_WITH_PASSWORD}\n    at ${PASSWORD}`),
      { input: URL_WITH_PASSWORD, meta: { url: URL_WITH_PASSWORD } },
    );

    const output = describeStartupError(error);

    expect(output).toMatch(/^Error\n\s+at /);
    expect(output).not.toContain(PASSWORD);
    expect(output).not.toContain('Invalid URL');
  });

  it('should not output a stack line that contains a URL', () => {
    const error = new Error('boom');
    error.stack = `Error: boom\n    at ${URL_WITH_PASSWORD}:1:1`;

    expect(describeStartupError(error)).toBe('Error');
  });

  it('should ignore names and codes that are not identifiers', () => {
    const error = {
      name: URL_WITH_PASSWORD,
      code: URL_WITH_PASSWORD,
      meta: { driverAdapterError: { cause: { kind: URL_WITH_PASSWORD } } },
    };

    expect(describeStartupError(error)).toBe('UnknownError');
  });

  it.each([undefined, null, URL_WITH_PASSWORD, 1])(
    'should not output a thrown value that is not an error (case %#)',
    (value) => {
      expect(describeStartupError(value)).toBe('UnknownError');
    },
  );
});
