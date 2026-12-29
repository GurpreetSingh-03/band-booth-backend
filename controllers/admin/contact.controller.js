const Contact = require('../../models/contact.model');
const { HTTP_STATUS } = require('../../config/constants');
const { parsePagination } = require('../../utils/pagination');
const { sendPaginated, sendError } = require('../../utils/response');

const listContacts = async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query);
    const search = req.query?.search || null;

    const result = await Contact.findAll({ search, page, limit, offset });
    return sendPaginated(res, {
      message: 'Contact submissions fetched successfully',
      items: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error('admin listContacts error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to fetch contact submissions',
    });
  }
};

module.exports = {
  listContacts,
};
