const { PAGINATION } = require('../config/constants');

const parsePagination = (
  query = {},
  { defaultLimit = PAGINATION.DEFAULT_LIMIT, maxLimit = PAGINATION.MAX_LIMIT } = {}
) => {
  const parsedPage = Number.parseInt(query.page, 10);
  const parsedLimit = Number.parseInt(query.limit, 10);

  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : PAGINATION.DEFAULT_PAGE;
  const limit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, maxLimit)
      : defaultLimit;
  const offset = (page - 1) * limit;

  return { page, limit, offset };
};

const buildPaginationMeta = ({ page, limit, total }) => {
  const totalCount = Number(total) || 0;
  const totalPages = Math.ceil(totalCount / limit) || 1;

  return {
    page,
    limit,
    total: totalCount,
    total_pages: totalPages,
    has_next: page < totalPages,
    has_prev: page > 1,
  };
};

module.exports = {
  parsePagination,
  buildPaginationMeta,
};
