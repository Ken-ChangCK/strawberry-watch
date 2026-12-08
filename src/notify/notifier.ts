/** 要發送的一則通知 */
export interface OutgoingMessage {
  text: string;
  /** 靜音通知（Telegram `disable_notification`） */
  silent: boolean;
}

/** 通知發送介面；失敗時拋出 `notifyFailed` 的 ObservationError */
export interface Notifier {
  send(message: OutgoingMessage): Promise<void>;
}
