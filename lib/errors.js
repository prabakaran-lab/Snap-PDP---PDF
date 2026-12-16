// An error whose message is safe and useful to show to the user.
class UserError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
module.exports = { UserError };
