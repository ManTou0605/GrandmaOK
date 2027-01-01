/** 類別名稱與錯誤代碼的格式；含有其他字元的內容一律不輸出。 */
const IDENTIFIER = /^\w{1,64}$/;
const STACK_FRAME = /^\s+at .+:\d+:\d+\)?$/;

/**
 * 將啟動錯誤轉為可以安全寫入日誌的說明。
 *
 * 原始訊息與附加屬性可能包含連線字串或密碼，因此只輸出類別名稱、錯誤代碼與
 * 程式呼叫位置，不輸出 message，也不得把錯誤物件直接交給 Logger。
 */
export function describeStartupError(error: unknown): string {
  const driverError = readProperty(
    readProperty(error, 'meta'),
    'driverAdapterError',
  );
  const codes = [
    readProperty(error, 'code'),
    readProperty(readProperty(driverError, 'cause'), 'kind'),
  ].filter(isIdentifier);
  const name = readProperty(error, 'name');

  const summary = [isIdentifier(name) ? name : 'UnknownError', ...codes];
  return [summary.join(' / '), ...readStackFrames(error)].join('\n');
}

function readProperty(source: unknown, key: string): unknown {
  return typeof source === 'object' && source !== null
    ? Reflect.get(source, key)
    : undefined;
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value);
}

function readStackFrames(error: unknown): string[] {
  const stack = readProperty(error, 'stack');
  return typeof stack === 'string'
    ? stack
        .split('\n')
        .filter((line) => STACK_FRAME.test(line) && !line.includes('://'))
    : [];
}
