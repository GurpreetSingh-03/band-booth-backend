const User = require('../../models/user.model');
const Booking = require('../../models/booking.model');
const { ROLES, USER_STATUSES, HTTP_STATUS } = require('../../config/constants');
const { parsePagination } = require('../../utils/pagination');
const { sendSuccess, sendPaginated, sendError } = require('../../utils/response');

const listUsers = async (req, res) => {
  try {
    await Booking.autoCompletePastBookings();
    const { page, limit, offset } = parsePagination(req.query);
    const { search, status, is_verified, sort_by, sort_order } = req.query;

    const { items, pagination } = await User.findCustomers({
      search: search || null,
      status: status || null,
      isVerified: is_verified ?? null,
      sortBy: sort_by || 'created_at',
      sortOrder: sort_order || 'desc',
      page,
      limit,
      offset,
    });

    return sendPaginated(res, {
      message: 'Customers fetched successfully',
      items,
      pagination,
    });
  } catch (error) {
    console.error('admin listUsers error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch customers',
    });
  }
};

const getUserDetail = async (req, res) => {
  try {
    await Booking.autoCompletePastBookings();
    const customer = await User.findCustomerDetail(req.params.id);
    if (!customer) {
      return sendError(res, {
        statusCode: HTTP_STATUS.NOT_FOUND,
        message: 'Customer not found',
      });
    }

    return sendSuccess(res, {
      message: 'Customer details fetched successfully',
      data: customer,
    });
  } catch (error) {
    console.error('admin getUserDetail error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch customer details',
    });
  }
};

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
  listUsers,
  getUserDetail,
  flagUser,
  deleteUser,
};
