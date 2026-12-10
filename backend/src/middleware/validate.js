const { validationResult } = require('express-validator');

function handleValidation(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  return res.status(422).json({
    message: 'Please check the information you entered.',
    errors: result.array().map((e) => ({ field: e.path, message: e.msg })),
  });
}

module.exports = { handleValidation };
