import { MsgOut } from './protocol.js';

/** 构造可向后兼容、可按 sequence 关联的输入执行回执。 */
export function buildInputStatus(msg, sessionId, viewportRevision, status, error = null, result = null) {
  if (msg.sequence == null) return null;
  return {
    type: MsgOut.INPUT_STATUS,
    sessionId,
    ackSequence: msg.sequence,
    status,
    inputType: msg.type,
    viewportRevision,
    ...(msg.physicalCode ? { physicalCode: msg.physicalCode } : {}),
    ...(msg.action ? { action: msg.action } : {}),
    ...(result?.finalX != null ? { finalX: result.finalX } : {}),
    ...(result?.finalY != null ? { finalY: result.finalY } : {}),
    ...(error ? { error } : {}),
  };
}
