const {
    validationResult,
    matchedData
} = require("express-validator");

const ApiError = require("../utils/ApiError");


// Handle validation errors

const validate = (req, res, next) => {

    const result = validationResult(req);

    if (!result.isEmpty()) {

        const errors = result
            .array({ onlyFirstError: true })
            .map(error => ({
                field: error.path || "request",
                message:
                    typeof error.msg === "string"
                        ? error.msg
                        : "Invalid input",
                location: error.location || "request"
            }));

        return next(
            new ApiError(
                400,
                "Request validation failed",
                errors
            )
        );
    }

    next();
};


// Extract only validated fields

const sanitizeRequest = (req, res, next) => {

    req.validatedData = {

        body: matchedData(req, {
            locations: ["body"],
            onlyValidData: true
        }),

        query: matchedData(req, {
            locations: ["query"],
            onlyValidData: true
        }),

        params: matchedData(req, {
            locations: ["params"],
            onlyValidData: true
        })
    };

    next();
};


// Combine validators and validation middleware

const validateRequest = (validators = []) => {

    if (!Array.isArray(validators)) {
        throw new Error("Validators must be an array");
    }

    return [
        ...validators,
        validate,
        sanitizeRequest
    ];
};


module.exports = {
    validate,
    sanitizeRequest,
    validateRequest
};