/** 可以直接显示给用户的错误。其他错误只写进终端，不发给浏览器 */
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
