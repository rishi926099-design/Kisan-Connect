const ApiError = require("../utils/ApiError");


const notFound = (req, res, next) => {

    return next(
        new ApiError(
            404,
            "Requested API endpoint not found"
        )
    );
};


module.exports = {
    notFound
};