const Contact = require('../models/contact.model');
const { HTTP_STATUS } = require('../config/constants');
const { buildContactEmailTemplate } = require('../utils/email');
const { sendSuccess, sendError } = require('../utils/response');

const submitContact = async (req, res) => {
  try {
    const { name, email, phone = null, message } = req.body;
    const contact = await Contact.createContact({ name, email, phone, message });

    // Generate the HTML/text email template without sending any email
    buildContactEmailTemplate({
      id: contact.id,
      name: contact.name,
      email: contact.email,
      phone: contact.phone,
      message: contact.message,
      createdAt: contact.created_at,
    });

    return sendSuccess(res, {
      statusCode: HTTP_STATUS.CREATED,
      message: 'Thank you! Your message has been submitted successfully.',
      data: contact,
    });
  } catch (error) {
    console.error('submitContact error:', error);
    return sendError(res, {
      statusCode: HTTP_STATUS.INTERNAL_SERVER_ERROR,
      message: 'Failed to submit contact form',
    });
  }
};

module.exports = {
  submitContact,
};
