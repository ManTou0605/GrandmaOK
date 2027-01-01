import type { Response } from 'express';

/** 客戶端在回應完成前斷線時，觸發回傳的 AbortSignal。 */
export function createDisconnectSignal(response: Response): AbortSignal {
  const controller = new AbortController();
  if (response.destroyed) {
    controller.abort();
  } else {
    // 正常完成回應後也會觸發 close，此時已沒有等候中的工作
    response.once('close', () => {
      if (!response.writableFinished) {
        controller.abort();
      }
    });
  }
  return controller.signal;
}
