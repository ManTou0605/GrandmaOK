import { stripVTControlCharacters } from 'node:util';

/** 擷取 stdout 與 stderr，供測試確認日誌內容；restore() 之前不會顯示在終端機。 */
export function captureOutput(): { read(): string; restore(): void } {
  let output = '';
  const spies = [process.stdout, process.stderr].map((stream) =>
    jest.spyOn(stream, 'write').mockImplementation((chunk) => {
      output += chunk.toString();
      return true;
    }),
  );
  return {
    // 移除顏色控制碼，內容才能直接比對
    read: () => stripVTControlCharacters(output),
    restore: () => spies.forEach((spy) => spy.mockRestore()),
  };
}
