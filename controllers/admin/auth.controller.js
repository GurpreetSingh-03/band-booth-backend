const { loginWithRole } = require('../../utils/auth');

// Admin Login: email and password (admin role only)
const login = (req, res) => loginWithRole({ req, res, expectedRole: 'admin' });

module.exports = {
  login,
};
