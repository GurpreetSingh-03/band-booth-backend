const User = require('../../models/user.model');
const { ROLES, USER_STATUSES, HTTP_STATUS } = require('../../config/constants');
const { sendSuccess, sendError } = require('../../utils/response');

const findManageableUser = async (req, res) => {
  const targetId = req.params.id;
  if (targetId === req.user.id) {
    sendError(res, {
      statusCode: HTTP_STATUS.BAD_REQUEST,
      message: 'You cannot modify or delete your own account',
    });
    return null;
  }

  const user = await User.findById(targetId);
  if (!user) {
    sendError(res, { statusCode: HTTP_STATUS.NOT_FOUND, message: 'User not found' });
    return null;
  }

  if (user.role === ROLES.ADMIN) {
    sendError(res, {
      statusCode: HTTP_STATUS.FORBIDDEN,
      message: 'Cannot modify or delete an admin account',
    });
    return null;
  }

  return user;
};

const flagUser = async (req, res) => {
  try {
    const user = await findManageableUser(req, res);
    if (!user) return;

    const nextStatus = req.body?.status || USER_STATUSES.SUSPENDED;
    const updated = await User.updateStatus(user.id, nextStatus);

    return sendSuccess(res, {
      message: `User account marked as ${nextStatus}`,
      data: updated,
    });
  } catch (error) {
    console.error('admin flagUser error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to update user status',
    });
  }
};

const deleteUser = async (req, res) => {
  try {
    const user = await findManageableUser(req, res);
    if (!user) return;

    if (await User.hasBookings(user.id)) {
      return sendError(res, {
        statusCode: HTTP_STATUS.CONFLICT,
        message: 'Cannot delete user with existing bookings. Suspend or archive the account instead.',
      });
    }

    await User.deleteUser(user.id);
    return sendSuccess(res, { message: 'User account deleted successfully' });
  } catch (error) {
    console.error('admin deleteUser error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to delete user account',
    });
  }
};

module.exports = {
  flagUser,
  deleteUser,
};
