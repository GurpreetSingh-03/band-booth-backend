const { sendSuccess } = require('../utils/response');

const getMyProfile = (req, res) => {
  const { id, email, role, is_verified, status, created_at, updated_at } = req.user;

  return sendSuccess(res, {
    message: 'Profile fetched successfully',
    data: {
      id,
      email,
      role,
      is_verified: Boolean(is_verified),
      status,
      created_at,
      updated_at,
    },
  });
};

module.exports = {
  getMyProfile,
};
