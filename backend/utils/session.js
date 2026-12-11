/* Promise wrappers for the callback-based session methods. */
function regenerate(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function save(req) {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function destroy(req) {
  return new Promise((resolve) => req.session.destroy(() => resolve()));
}

module.exports = { regenerate, save, destroy };
