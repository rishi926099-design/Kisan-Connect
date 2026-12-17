const ApiError = require("../utils/ApiError");

const errorHandler = (err, req, res, next) => {

    if (res.headersSent) {
        return next(err);
    }

    let statusCode = 500;
    let message = "Internal server error";
    let errors = [];


    // Custom API Error

    if (err instanceof ApiError) {

        statusCode = err.statusCode;
        message = err.message;
        errors = err.errors || [];
    }


    // Mongoose Validation Error

    else if (err.name === "ValidationError") {

        statusCode = 400;
        message = "Validation failed";

        errors = Object.keys(err.errors || {}).map(field => ({
            field,
            message: "Invalid or missing field value"
        }));
    }


    // Invalid MongoDB ObjectId

    else if (err.name === "CastError") {

        statusCode = 400;
        message = "Invalid resource ID";
    }


    // MongoDB Duplicate Key Error

    else if (err.code === 11000) {

        statusCode = 409;
        message = "Resource already exists";
    }


    // JWT Errors

    else if (err.name === "JsonWebTokenError") {

        statusCode = 401;
        message = "Invalid access token";
    }

    else if (err.name === "TokenExpiredError") {

        statusCode = 401;
        message = "Access token expired";
    }


    // Invalid JSON Request

    else if (err.type === "entity.parse.failed") {

        statusCode = 400;
        message = "Invalid JSON request body";
    }


    // Request Payload Too Large

    else if (err.type === "entity.too.large") {

        statusCode = 413;
        message = "Request payload is too large";
    }


    // Validate HTTP Status Code

    if (
        !Number.isInteger(statusCode) ||
        statusCode < 400 ||
        statusCode > 599
    ) {
        statusCode = 500;
    }


    // Server Error Protection

    if (statusCode >= 500) {

        console.error("Server Error:", {
            name: err.name,
            statusCode,
            method: req.method
        });

        message = "Internal server error";
        errors = [];
    }


    // Standard Error Response

    return res.status(statusCode).json({
        success: false,
        statusCode,
        message,
        data: null,
        errors
    });
};


module.exports = {
    errorHandler
};