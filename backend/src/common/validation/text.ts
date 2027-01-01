/** 以 Unicode Code Point 計算長度；String.length 會把一個 emoji 算成 2。 */
export function countCodePoints(value: string): number {
  return Array.from(value).length;
}

/** 是否含有不成對的 surrogate。u 模式下，成對的 surrogate 會視為一個字元，不會符合。 */
export function hasLoneSurrogate(value: string): boolean {
  return /\p{Surrogate}/u.test(value);
}

export function hasControlCharacter(value: string): boolean {
  return /\p{Cc}/u.test(value);
}
