const getPagination = (query = {}) => {

    const pageValue = Number(query.page);
    const limitValue = Number(query.limit);

    const page =
        Number.isSafeInteger(pageValue) && pageValue > 0
            ? Math.min(pageValue, 10000)
            : 1;

    const limit =
        Number.isSafeInteger(limitValue) && limitValue > 0
            ? Math.min(limitValue, 100)
            : 10;

    const skip = (page - 1) * limit;

    return {
        page,
        limit,
        skip
    };
};


const getPaginationMeta = (totalItems, page, limit) => {

    const totalPages = Math.ceil(totalItems / limit);

    return {
        totalItems,
        totalPages,
        currentPage: page,
        itemsPerPage: limit,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1 && totalPages > 0,
        nextPage: page < totalPages ? page + 1 : null,
        previousPage:
            page > 1 && totalPages > 0
                ? Math.min(page - 1, totalPages)
                : null
    };
};


const paginate = async (model, filter = {}, query = {}) => {

    const { page, limit, skip } = getPagination(query);

    const [data, totalItems] = await Promise.all([
        model
            .find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),

        model.countDocuments(filter)
    ]);

    return {
        data,
        pagination: getPaginationMeta(
            totalItems,
            page,
            limit
        )
    };
};


module.exports = {
    getPagination,
    getPaginationMeta,
    paginate
};